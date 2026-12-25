(function () {
  "use strict";
  const KEY = "fep-custom-fields-v1";
  const REPO = "rahulcv1003/fepautomation";
  const FIELD = 'input:not([type="hidden"]):not([type="password"]):not([type="file"]):not([type="submit"]):not([type="button"]):not([type="reset"]), textarea, select, .ant-select';
  const clean = value => String(value || "").replace(/\s+/g, " ").trim();
  const visible = element => !!element && !!element.getClientRects().length;
  const PAUSED_KEY = "fep-customizations-paused-v1";
  // Buttons, links, and tabs that a flow may click, and places a flow button may sit beside.
  const CLICKABLE = 'button, a[href], [role="button"], [role="tab"], [role="switch"], [role="menuitem"], .ant-radio-button-wrapper, .ant-segmented-item, input[type="submit"], input[type="button"]';
  const ANCHOR = `h1, h2, h3, h4, h5, h6, legend, label, .ant-card-head-title, .ant-tag, .ant-typography, ${CLICKABLE}`;
  const OWN_UI = '[data-fep-tools], [id^="fep-"]';
  let panel, pickerCleanup, busy = false, autofillSession = null, stopRequested = false, nestedRun = false;

  function pagePattern(path = location.pathname) {
    return path.split("/").map(part => /^\d+$/.test(part) || /^[a-f\d]{24}$/i.test(part) || /^[a-f\d]{8}-[a-f\d-]{27,}$/i.test(part) ? "*" : part).join("/");
  }
  function matches(rule) {
    const pattern = rule.path.split("*").map(part => part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("[^/]+");
    return (rule.host === "*" || rule.host === location.hostname) && new RegExp(`^${pattern}$`).test(location.pathname);
  }
  // One damaged entry must not block every autofill run.
  function wellFormed(rule) {
    return !!rule && typeof rule === "object" &&
      ["id", "name", "host", "path"].every(key => typeof rule[key] === "string") &&
      !!rule.locator && ["kind", "value", "type"].every(key => typeof rule.locator[key] === "string") &&
      Number.isInteger(rule.locator.count) && Number.isInteger(rule.locator.occurrence) &&
      (rule.mode !== "generate" || ["name", "mobile", "email", "pan", "number", "date", "text", "first", "last", "random"].includes(rule.generate?.kind));
  }
  async function rules() {
    const result = await chrome.storage.local.get(KEY);
    return Array.isArray(result[KEY]) ? result[KEY].filter(wellFormed) : [];
  }
  async function save(items) { await chrome.storage.local.set({ [KEY]: items }); }
  // Every change re-reads storage first and waits its turn, so quick edits, or a save
  // made in another tab, are not overwritten with an old copy.
  let updating = Promise.resolve();
  function updateRules(change) {
    const work = async () => { const items = change(await rules()); await save(items); return items; };
    const result = updating.then(work, work);
    updating = result.catch(() => {});
    return result;
  }
  async function isPaused() { return (await chrome.storage.local.get(PAUSED_KEY))[PAUSED_KEY] === true; }
  async function setPaused(value) { await chrome.storage.local.set({ [PAUSED_KEY]: !!value }); }
  async function activeRules() {
    if (await isPaused()) return [];
    return (await rules()).filter(rule => rule.enabled && matches(rule));
  }
  async function setEnabled(id, enabled) {
    await updateRules(items => {
      const rule = items.find(item => item.id === id);
      if (!rule) throw new Error("This saved field no longer exists.");
      const twin = enabled && items.find(item => item.id !== id && item.enabled && item.path === rule.path &&
        (item.host === rule.host || item.host === "*" || rule.host === "*") &&
        (sameLocator(item.locator, rule.locator) || sameTarget(item, rule)));
      if (twin) throw new Error(`“${twin.name}” is already on for this field. Turn it off first.`);
      return items.map(item => item.id === id ? { ...item, enabled } : item);
    });
  }
  // Two saved fields can reach one control, or one radio group, in different ways.
  function sameTarget(a, b) {
    const first = probe(a).element, second = probe(b).element;
    return !!first && !!second && (first === second || sameRadioGroup(first, second));
  }
  function sameLocator(a, b) {
    return a.kind === b.kind && a.value === b.value && a.type === b.type && a.occurrence === b.occurrence;
  }
  function typeOf(element) {
    if (element.matches(".ant-select, select")) return "dropdown";
    if (element.matches('input[type="checkbox"]')) return "checkbox";
    if (element.matches('input[type="radio"]')) return "radio";
    if (element.matches('input[type="date"]')) return "date";
    return "text";
  }
  function fields() {
    return Array.from(document.querySelectorAll(FIELD)).filter(element =>
      visible(element) && !element.closest("#fep-launcher, #fep-popup, [data-fep-tools]") &&
      !(element.matches("input") && element.closest(".ant-select")));
  }
  function labelOf(element) {
    const item = element.closest(".ant-form-item");
    const label = element.labels?.[0]?.cloneNode(true);
    label?.querySelectorAll("input, select, textarea, button").forEach(node => node.remove());
    return clean(label?.textContent || element.getAttribute("aria-label") ||
      item?.querySelector(".ant-form-item-label label, .ant-form-item-label")?.textContent ||
      element.getAttribute("placeholder") || element.getAttribute("name") || element.id).replace(/^\*\s*/, "");
  }
  function textOf(element) {
    return clean(element.innerText || element.value || element.getAttribute("aria-label") || element.getAttribute("title"));
  }
  function targets(type) {
    const selector = type === "click" ? CLICKABLE : ANCHOR;
    return Array.from(document.querySelectorAll(selector)).filter(element => visible(element) && !element.closest(OWN_UI) &&
      (type !== "click" || !element.parentElement?.closest(CLICKABLE)));
  }
  function candidates(locator) {
    if (["click", "anchor"].includes(locator.type)) {
      return targets(locator.type).filter(element => locator.kind === "text"
        ? textOf(element) === locator.value : element.getAttribute(locator.kind) === locator.value);
    }
    return fields().filter(element => {
      if (typeOf(element) !== locator.type) return false;
      if (locator.kind === "label") return labelOf(element) === locator.value;
      return element.getAttribute(locator.kind) === locator.value;
    });
  }
  function describe(element) {
    const type = typeOf(element);
    const label = labelOf(element);
    for (const kind of ["data-testid", "name", "label", "id", "placeholder"]) {
      const value = kind === "label" ? label : element.getAttribute(kind);
      if (!value) continue;
      const locator = { kind, value, type };
      const found = candidates(locator);
      if (found.length === 1) return { ...locator, count: 1, occurrence: 0 };
    }
    if (label) {
      const locator = { kind: "label", value: label, type };
      const found = candidates(locator);
      return { ...locator, count: found.length, occurrence: found.indexOf(element) };
    }
    throw new Error("This field has no stable label or attribute. Ask the page developer to add one.");
  }
  function describeTarget(element, type) {
    const text = textOf(element);
    for (const kind of ["data-testid", "text", "id"]) {
      const value = kind === "text" ? text : element.getAttribute(kind);
      if (!value || value.length > 120) continue;
      if (candidates({ kind, value, type }).length === 1) return { kind, value, type, count: 1, occurrence: 0 };
    }
    if (!text || text.length > 120) throw new Error("This item has no short, stable text to find it by. Pick a different one.");
    const found = candidates({ kind: "text", value: text, type });
    return { kind: "text", value: text, type, count: found.length, occurrence: found.indexOf(element) };
  }
  // `missing` means the field is simply not available now; any other error means the page changed shape.
  function probe(rule) {
    const found = candidates(rule.locator);
    if (!found.length) return { missing: true, error: "Field missing or its matches changed. Pick it again." };
    if (found.length !== rule.locator.count) return { error: "Field missing or its matches changed. Pick it again." };
    const element = found[rule.locator.occurrence];
    if (!element || element.disabled || element.readOnly || element.getAttribute("aria-disabled") === "true" || element.classList.contains("ant-select-disabled")) {
      return { missing: true, error: "Field is missing, disabled, or read-only." };
    }
    return { element };
  }
  function resolve(rule) {
    const { element, error } = probe(rule);
    if (error) throw new Error(error);
    return element;
  }
  function sameRadioGroup(a, b) {
    if (typeOf(a) !== "radio" || typeOf(b) !== "radio") return false;
    const group = a.closest(".ant-radio-group");
    return (!!a.name && a.name === b.name && a.form === b.form) || (!!group && group === b.closest(".ant-radio-group"));
  }
  function targetsField(rule, field) {
    const found = candidates(rule.locator);
    // A changed match count is reported when the rule is applied, never guessed around.
    if (found.length !== rule.locator.count) return found.includes(field);
    const element = found[rule.locator.occurrence];
    // Radios with neither a name nor a group can only be tied together by their shared label.
    if (rule.locator.type === "radio" && found.includes(field) && !field.name && !field.closest(".ant-radio-group")) return true;
    return !!element && (element === field || sameRadioGroup(element, field));
  }

  const letters = length => Array.from(crypto.getRandomValues(new Uint32Array(length)), value => String.fromCharCode(65 + value % 26)).join("");
  const randomInt = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
  function formatDate(date, format) {
    const parts = { DD: String(date.getDate()).padStart(2, "0"), MM: String(date.getMonth() + 1).padStart(2, "0"), YYYY: String(date.getFullYear()) };
    return format.replace(/DD|MM|YYYY/g, key => parts[key]);
  }
  // Test data only: mobiles start with 4 or 5 so they never reach a real Indian subscriber.
  async function generate(spec, type) {
    const profile = async () => clean((await chrome.storage.local.get("fep-master-user-name"))["fep-master-user-name"]) || letters(4);
    const date = (days, format) => { const value = new Date(); value.setDate(value.getDate() + days); return formatDate(value, format); };
    switch (spec?.kind) {
      case "name": return `Test ${await profile()}`;
      case "mobile": return `${randomInt(4, 5)}${String(randomInt(0, 999999999)).padStart(9, "0")}`;
      case "email": return `test.${Date.now().toString(36)}${letters(4).toLowerCase()}@example.com`;
      case "pan": return `${letters(3)}P${letters(1)}${randomInt(1000, 9999)}${letters(1)}`;
      case "number": return String(randomInt(Math.ceil(Number(spec.min)), Math.floor(Number(spec.max))));
      case "date": return date(Number(spec.days) || 0, type === "date" ? "YYYY-MM-DD" : spec.format || "DD-MM-YYYY");
      case "text": {
        const values = { name: await profile(), random: letters(5), number: String(randomInt(1000, 9999)), today: date(0, "DD-MM-YYYY") };
        return String(spec.template || "").replace(/\{(name|random|number|today)\}/g, (_, key) => values[key]);
      }
      default: throw new Error("Choose what to generate for this field.");
    }
  }
  // Turns a "generate" rule into a concrete one, so filling and verification use the same value.
  async function prepare(rule) {
    if (rule.mode !== "generate") return rule;
    if (rule.locator.type === "dropdown") return { ...rule, pick: rule.generate?.kind || "first" };
    return { ...rule, value: await generate(rule.generate, rule.locator.type) };
  }
  function choose(options, pick) {
    return pick === "last" ? options[options.length - 1] : pick === "random" ? options[randomInt(0, options.length - 1)] : options[0];
  }
  function setValue(element, value, commit = true) {
    const prototype = element.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype :
      element.tagName === "SELECT" ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(prototype, "value").set.call(element, value);
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
    if (commit) element.dispatchEvent(new Event("blur", { bubbles: true }));
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  function clickControl(element) {
    element.scrollIntoView({ block: "nearest" });
    const options = { bubbles: true, cancelable: true, composed: true, view: window, button: 0 };
    if (window.PointerEvent) element.dispatchEvent(new PointerEvent("pointerdown", { ...options, buttons: 1, pointerId: 1, pointerType: "mouse" }));
    element.dispatchEvent(new MouseEvent("mousedown", { ...options, buttons: 1 }));
    if (window.PointerEvent) element.dispatchEvent(new PointerEvent("pointerup", { ...options, buttons: 0, pointerId: 1, pointerType: "mouse" }));
    element.dispatchEvent(new MouseEvent("mouseup", { ...options, buttons: 0 }));
    element.dispatchEvent(new MouseEvent("click", { ...options, buttons: 0 }));
  }
  function valueMatches(element, expected) {
    if (element.value === String(expected)) return true;
    // Ant InputNumber uses type=text, but normalizes values such as 0123 to 123.
    // Keep exact comparison for ordinary text fields (phone numbers, IDs, etc.).
    if (!element.matches('input[type="number"], input[role="spinbutton"], input.ant-input-number-input')) return false;
    const number = value => {
      const text = String(value).trim();
      if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text)) return null;
      const parsed = Number(text);
      return Number.isFinite(parsed) ? parsed : null;
    };
    const wanted = number(expected), actual = number(element.value);
    return wanted !== null && actual !== null && wanted === actual;
  }
  async function fill(source) {
    if (!matches(source)) throw new Error("Page changed; skipped.");
    let rule = await prepare(source);
    const element = resolve(rule);
    const type = rule.locator.type;
    if (type === "dropdown" && element.matches(".ant-select")) {
      if (element.classList.contains("ant-select-multiple")) throw new Error("Multi-select dropdowns are not supported yet.");
      const trigger = element.querySelector(".ant-select-selector");
      if (!trigger) throw new Error("Dropdown control is unavailable.");
      const input = element.querySelector("input");
      input?.focus();
      if (input?.getAttribute("aria-expanded") !== "true") clickControl(trigger);
      const dropdownId = input?.getAttribute("aria-controls") || input?.getAttribute("aria-owns");
      const findDropdown = () => {
        const owned = dropdownId && document.getElementById(dropdownId);
        if (owned) {
          const dropdown = owned.closest(".ant-select-dropdown") || owned;
          if (visible(dropdown)) return dropdown;
        }
        const shown = Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(visible);
        return shown.length === 1 ? shown[0] : null;
      };
      let selected = false;
      let searched = false;
      try {
        for (let attempt = 0; attempt < 40; attempt++) {
          if (!matches(rule)) throw new Error("Page changed while filling.");
          const dropdown = findDropdown();
          const options = dropdown ? Array.from(dropdown.querySelectorAll(".ant-select-item-option")).filter(visible) : [];
          const optionText = item => clean(item.querySelector(".ant-select-item-option-content")?.textContent || item.textContent);
          const usable = options.filter(item => !item.classList.contains("ant-select-item-option-disabled") && item.getAttribute("aria-disabled") !== "true");
          const option = rule.pick ? choose(usable, rule.pick) : usable.find(item => optionText(item) === clean(rule.value));
          if (option && rule.pick) rule = { ...rule, value: optionText(option), pick: undefined };
          if (option) { clickControl(option); selected = true; break; }
          // Try the loaded options first. Search without blurring: blur can close
          // rc-select before its option receives the mouse events that select it.
          if (attempt >= 4 && !searched && !rule.pick && input && !input.readOnly && element.classList.contains("ant-select-show-search")) {
            setValue(input, rule.value, false);
            searched = true;
          }
          await wait(75);
        }
        if (!selected) throw new Error(rule.pick ? "This dropdown has no options to choose from yet." : `Dropdown option unavailable: ${rule.value}`);
        let confirmed = false;
        for (let attempt = 0; attempt < 10; attempt++) {
          await wait(60);
          if (!matches(rule)) throw new Error("Page changed while filling.");
          const current = resolve(rule);
          if (clean(current.querySelector(".ant-select-selection-item")?.textContent) === clean(rule.value)) { confirmed = true; break; }
        }
        if (!confirmed) throw new Error("Dropdown selection was not confirmed. The search text alone is not a selected value.");
      } finally {
        if (!selected && searched && input?.isConnected) setValue(input, "", false);
        if (input?.isConnected) input.blur();
      }
    } else if (type === "dropdown") {
      const usable = Array.from(element.options).filter(option => !option.disabled && !option.parentElement.disabled);
      const options = rule.pick ? [choose(usable.filter(option => option.value !== ""), rule.pick)].filter(Boolean)
        : usable.filter(option => clean(option.textContent) === clean(rule.value));
      if (options.length !== 1) throw new Error("Dropdown option missing or ambiguous.");
      setValue(element, options[0].value);
    } else if (type === "checkbox" || type === "radio") {
      const desired = rule.value === "true";
      if (type === "radio" && !desired) throw new Error("Select the radio option you want checked.");
      if (element.checked !== desired) element.click();
      if (element.checked !== desired) throw new Error("Selection was not confirmed.");
    } else {
      element.focus();
      const picker = element.closest(".ant-picker");
      setValue(element, rule.value, !picker);
      // Ant date pickers commit typed dates on Enter, as the built-in steps do.
      if (picker) for (const type of ["keydown", "keyup"]) element.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: "Enter", code: "Enter", keyCode: 13 }));
      element.blur();
      // Allow controlled fields to normalize or replace the input after React renders.
      let current;
      for (let attempt = 0; attempt < 5; attempt++) {
        await wait(60);
        if (!matches(rule)) throw new Error("Page changed while filling.");
        current = resolve(rule);
      }
      if (!valueMatches(current, rule.value)) throw new Error(`Value was not accepted. Requested “${rule.value}”; field shows “${current.value}”. Check the field's allowed range and format.`);
    }
    await wait(100);
  }

  // Opens a dropdown just long enough to list its options, then closes it without choosing.
  async function readOptions(element) {
    const text = option => clean(option.querySelector?.(".ant-select-item-option-content")?.textContent || option.textContent);
    if (element.matches("select")) return Array.from(element.options).filter(option => !option.disabled && option.value !== "").map(text);
    const trigger = element.querySelector(".ant-select-selector"), input = element.querySelector("input");
    if (!trigger || element.classList.contains("ant-select-disabled")) return [];
    input?.focus();
    if (input?.getAttribute("aria-expanded") !== "true") clickControl(trigger);
    const found = new Set();
    let shown;
    for (let attempt = 0; attempt < 25; attempt++) {
      await wait(80);
      const owned = document.getElementById(input?.getAttribute("aria-controls") || input?.getAttribute("aria-owns") || "")?.closest(".ant-select-dropdown");
      shown = visible(owned) ? owned : Array.from(document.querySelectorAll(".ant-select-dropdown")).filter(visible).pop();
      if (shown?.querySelector(".ant-select-item-option")) break;
    }
    const collect = () => shown?.querySelectorAll(".ant-select-item-option").forEach(option => found.add(text(option)));
    collect();
    const list = shown?.querySelector(".rc-virtual-list-holder");
    for (let step = 0; list && step < 40 && list.scrollTop + list.clientHeight < list.scrollHeight - 1; step++) {
      list.scrollTop += list.clientHeight; await wait(40); collect();
    }
    if (list) list.scrollTop = 0;
    input?.dispatchEvent(new KeyboardEvent("keydown", { bubbles: true, cancelable: true, key: "Escape", code: "Escape", keyCode: 27 }));
    input?.blur();
    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    return Array.from(found).filter(Boolean);
  }

  function el(tag, text, parent) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    parent?.appendChild(node);
    return node;
  }
  function button(text, parent, action, secondary = false) {
    const node = el("button", text, parent);
    node.type = "button";
    if (secondary) node.className = "secondary";
    node.addEventListener("click", async () => {
      node.disabled = true;
      try { await action(); } catch (error) { status(friendlyError(error), true); }
      finally { node.disabled = node.dataset.sent === "true"; }
    });
    return node;
  }
  function friendlyError(error) {
    return /context invalidated|reading 'local'/i.test(error.message) ? "The extension was updated. Refresh this page, then try again." : error.message;
  }
  function status(text, error = false) {
    if (!panel) return;
    const node = panel.querySelector("[role=status]");
    node.textContent = text;
    node.style.color = error ? "#b42318" : "#166534";
    if (!error) dirty = false;
  }
  let dirty = false, opener = null, onClose = null;
  function close(next) {
    pickerCleanup?.();
    panel?.host.remove();
    panel = null;
    dirty = false;
    document.removeEventListener("keydown", escape);
    const done = onClose; onClose = null; done?.();
    if (next !== "replace") { if (opener?.isConnected && opener !== document.body) opener.focus(); opener = null; }
  }
  // Escape and backdrop clicks are easy to trigger by accident, so they never drop typed values.
  function dismiss() {
    if (!dirty) { close(); return; }
    const open = panel.querySelector(".discard");
    if (open) { open.remove(); return; }
    const bar = el("div", undefined, panel.querySelector(".card")); bar.className = "discard"; bar.setAttribute("role", "alert");
    el("span", "Discard your changes?", bar);
    button("Discard", bar, () => close());
    button("Keep editing", bar, () => bar.remove(), true).focus();
  }
  function escape(event) { if (event.key === "Escape") dismiss(); }
  function modal(title, intro, options = {}) {
    if (!panel) opener = document.activeElement;
    close("replace");
    onClose = options.onClose || null;
    const host = el("div", undefined, document.body);
    host.dataset.fepTools = "true";
    host.style.cssText = "position:fixed;inset:0;z-index:2147483647";
    const root = host.attachShadow({ mode: "open" });
    panel = root;
    el("style", `:host{font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#242529;color-scheme:light;-webkit-font-smoothing:antialiased}*{box-sizing:border-box}.backdrop{position:absolute;inset:0;background:#11121666;backdrop-filter:blur(5px);display:grid;place-items:center;padding:24px}.card{width:660px;max-width:100%;max-height:88vh;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#d2d3d5 transparent;background:#fcfcfc;border:1px solid #e0e1e3;border-radius:20px;box-shadow:0 24px 80px #00000026;padding:32px}h2{margin:0;font-size:24px;line-height:1.2;font-weight:600;letter-spacing:-.9px}p{color:#5f6268;margin:12px 0 24px;font-size:12px;line-height:1.65}label{display:block;font-size:11px;font-weight:550;letter-spacing:.1px;margin-top:20px;color:#57595f}input,select,textarea{display:block;width:100%;font:400 13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;border:1px solid #8b8e95;border-radius:7px;padding:11px 12px;margin-top:7px;background:#fff;color:#25262a;transition:border-color .15s;box-shadow:0 1px 2px #00000003}input:hover,select:hover,textarea:hover{border-color:#5f6268}input:disabled,select:disabled{background:#f2f2f3;color:#7b7d83}textarea{min-height:96px;resize:vertical}button{font:500 12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:10px 16px;border:1px solid #242529;border-radius:7px;background:#242529;color:#fff;cursor:pointer;transition:background .15s,border-color .15s;white-space:normal}button:hover:not(:disabled){background:#3c3e43;border-color:#3c3e43}button:active:not(:disabled){background:#111215}button:disabled{opacity:.45;cursor:wait}.secondary{background:#f1f1f3;border-color:#e5e5e8;color:#484a50}.secondary:hover:not(:disabled){background:#e6e7e9;border-color:#d4d5d8}.actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:20px}.top{display:flex;align-items:flex-start;justify-content:space-between;gap:24px}.top button{background:transparent;border:1px solid #e0e1e4;color:#5f6268;padding:6px 12px;font-size:12px;min-height:32px}.top button:hover{background:#ededf0;color:#242529}.rule{border:1px solid #e1e2e5;border-radius:10px;padding:12px 14px;margin-top:10px;background:#fff}.rule-head{display:flex;align-items:center;gap:8px}.rule-head strong{flex:1;min-width:0;overflow-wrap:anywhere}.pill{font-size:11px;font-weight:550;border-radius:20px;padding:1px 9px;background:#e7f3ea;color:#166534}.pill.off{background:#f0f0f2;color:#5f6268}.rule[data-off] strong,.rule[data-off] .rule-value{color:#5f6268!important}.rule .rule-value{color:#242529!important;font-size:12px!important}.filters{display:flex;gap:12px;align-items:center;margin-top:18px}.filters label{margin:0}.filters label:first-child{flex:1}.filters input[type=checkbox]{display:inline-block;width:auto;margin:0 6px 0 0;box-shadow:none;vertical-align:middle}.rule strong{font-size:13px;font-weight:600;letter-spacing:-.15px}.rule p{margin:6px 0;font-size:11px;overflow-wrap:anywhere;color:#5f6268}.rule .actions{margin-top:8px;gap:6px}.rule button{font-size:12px;padding:5px 12px;min-height:32px}.muted{font-size:11px;color:#5f6268} [role=status]{white-space:pre-line;margin-top:16px;font-size:12px;overflow-wrap:anywhere}[role=status]:not(:empty){position:sticky;bottom:0;padding:10px 12px;background:#fff;border:1px solid #dcdde0;border-radius:8px;box-shadow:0 4px 16px #00000014}.discard{position:sticky;bottom:0;display:flex;align-items:center;gap:8px;margin-top:12px;padding:10px 12px;background:#fff;border:1px solid #8b8e95;border-radius:8px;box-shadow:0 4px 16px #00000014}.discard span{flex:1}.live{background:#fef3f2!important;border:1px solid #fda29b!important;color:#b42318!important}.live p{color:#b42318!important}button.danger{background:#b42318;border-color:#b42318}button.danger:hover:not(:disabled){background:#912018;border-color:#912018}.raw-key{font-weight:400;font-size:11px;color:#5f6268;margin-left:6px}:focus-visible{outline:2px solid #687e91;outline-offset:3px}@media(max-width:520px){.backdrop{padding:12px}.card{padding:24px 20px;border-radius:16px;max-height:94vh}h2{font-size:21px}.top{gap:12px}.rule{padding:16px}}@media(prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}`, root);
    el("style", ".backdrop{grid-template-columns:minmax(0,1fr);justify-items:center}.card{min-width:0}", root);
    const backdrop = el("div", undefined, root); backdrop.className = "backdrop";
    const card = el("section", undefined, backdrop); card.className = "card";
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true");
    const top = el("div", undefined, card); top.className = "top";
    const heading = el("h2", title, top); heading.id = "heading";
    card.setAttribute("aria-labelledby", "heading");
    const closer = button("Close", top, () => close(), true);
    el("p", intro, card);
    const body = el("div", undefined, card);
    const message = el("div", "", card); message.setAttribute("role", "status");
    backdrop.addEventListener("click", event => { if (event.target === backdrop) dismiss(); });
    body.addEventListener("input", () => { dirty = options.keepsDraft !== true; });
    root.addEventListener("keydown", event => {
      if (event.key !== "Tab") return;
      const nodes = Array.from(card.querySelectorAll("button,input,textarea,select,a[href]")).filter(node => !node.disabled);
      const first = nodes[0], last = nodes[nodes.length - 1];
      if (event.shiftKey && root.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && root.activeElement === last) { event.preventDefault(); first.focus(); }
    });
    document.addEventListener("keydown", escape);
    closer.focus();
    return body;
  }
  function input(label, parent, value = "", tag = "input") {
    const wrapper = el("label", label, parent);
    const node = el(tag, undefined, wrapper); node.value = value;
    node.setAttribute("aria-label", label);
    return node;
  }
  // Shows "Paid amount" for details.paid_amount; the full key stays visible beside it.
  function friendlyLabel(node, key) {
    const name = key.split(".").filter(part => !/^\d+$/.test(part)).pop() || key;
    const words = name.replace(/([a-z\d])([A-Z])/g, "$1 $2").replace(/_/g, " ").toLowerCase();
    node.parentElement.firstChild.textContent = words[0].toUpperCase() + words.slice(1);
    const raw = document.createElement("span"); raw.className = "raw-key"; raw.textContent = key;
    node.parentElement.insertBefore(raw, node);
  }
  function select(label, parent, values, current) {
    const node = input(label, parent, "", "select");
    for (const [value, text] of values) { const option = el("option", text, node); option.value = value; }
    node.value = current;
    return node;
  }

  function upsertRule(rule) {
    return updateRules(items => items.some(item => item.id === rule.id) ? items.map(item => item.id === rule.id ? rule : item) : [...items, rule]);
  }
  function removeRule(id) { return updateRules(items => items.filter(item => item.id !== id)); }
  async function editor(element, existing) {
    const locator = existing?.locator || describe(element);
    const body = modal(existing ? "Edit custom field" : "Save a custom field", "Choose a value and where it applies. Fields are filled only when you ask; forms are never submitted.");
    const name = input("Rule name", body, existing?.name || labelOf(element) || locator.value);
    const type = select("Field type", body, [["text","Text / number / email"],["dropdown","Dropdown"],["date","Date (native date field)"],["checkbox","Checkbox"],["radio","Radio option"]], locator.type);
    type.disabled = true;
    let value;
    if (["skip","generate"].includes(existing?.mode)) {
      value = { value: existing.value ?? "" };
      el("p", existing.mode === "skip" ? "Autofill leaves this field alone. Use Customize this page to change that." : "Autofill generates this value on every run. Use Customize this page to change it.", body);
    }
    else if (["checkbox","radio"].includes(locator.type)) value = select("Value", body, locator.type === "radio" ? [["true","Checked"]] : [["true","Checked"],["false","Unchecked"]], existing?.value || "true");
    else {
      const currentValue = element?.matches("select") ? element.selectedOptions[0]?.textContent : element?.matches(".ant-select") ? element.querySelector(".ant-select-selection-item")?.textContent : element?.value;
      value = input(locator.type === "dropdown" ? "Exact option text" : "Value to fill", body, existing?.value ?? clean(currentValue), element?.matches("textarea") ? "textarea" : "input");
      if (locator.type === "dropdown") el("p", "Enter the exact field value as displayed in the dropdown, including spelling and capitalization. For example: Residential. The rule will not pick a different option if it cannot find that value.", body).className = "muted";
      if (locator.type === "date") value.type = "date";
    }
    const host = select("Environment", body, [[location.hostname, `This host: ${location.hostname}`],["*","All supported environments"]], existing?.host || location.hostname);
    if (existing && !["*",location.hostname].includes(existing.host)) { const option=el("option",existing.host,host);option.value=existing.host;host.value=existing.host; }
    const path = input("Page path (* matches one path segment)", body, existing?.path || pagePattern());
    el("p", `Match: ${locator.kind} “${locator.value}”${locator.count > 1 ? ` · occurrence ${locator.occurrence+1} of ${locator.count}. Recheck after layout changes.` : ""}. Query parameters are ignored.`, body).className="muted";
    const actions = el("div", undefined, body); actions.className="actions";
    button("Save rule", actions, async () => {
      if (!name.value.trim() || !path.value.startsWith("/") || path.value.includes("?") || path.value.includes("#")) throw new Error("Enter a name and a page path starting with /, without query parameters or fragments.");
      if (locator.type === "dropdown" && !existing?.mode && !value.value.trim()) throw new Error("Enter the exact dropdown option text.");
      const rule = {...existing, id: existing?.id || crypto.randomUUID(), name:name.value.trim(), locator, value:value.value, host:host.value, path:path.value.trim(), enabled:existing?.enabled ?? true};
      await upsertRule(rule); await manager(); status("Rule saved. Use Test to check it on this page.");
    });
    button("Cancel", actions, manager, true);
  }
  const PICK_HINTS = {
    field: "Click a text field, dropdown, date, checkbox, or radio option · Esc to cancel",
    click: "Click the button, link, or tab this step should press · Esc to cancel",
    anchor: "Click a button, heading, or label to place your button beside it · Esc to cancel"
  };
  // Resolves with the chosen element, or null when cancelled. The page never receives the click.
  function pickElement(kind = "field") {
    close();
    return new Promise(resolvePick => {
      const host=el("div",undefined,document.body); host.dataset.fepTools="true";
      host.style.cssText="position:fixed;top:18px;left:50%;transform:translateX(-50%);z-index:2147483647;background:#242529;color:#fafafa;padding:14px 22px;border-radius:12px;font:14px system-ui;box-shadow:0 8px 30px #0004;pointer-events:none";
      host.setAttribute("role","status");host.textContent=PICK_HINTS[kind];
      const highlight=el("div",undefined,document.body); highlight.dataset.fepTools="true";
      highlight.style.cssText="position:fixed;pointer-events:none;border:2px solid #5c6f80;background:#5c6f8012;border-radius:5px;z-index:2147483646;display:none";
      const targetOf=node=>{
        if(!node?.closest || node.closest(OWN_UI))return null;
        if(kind==="click"){let found=node.closest(CLICKABLE);while(found?.parentElement?.closest(CLICKABLE))found=found.parentElement.closest(CLICKABLE);return found;}
        if(kind==="anchor")return node.closest(ANCHOR);
        const target=node.closest(".ant-select") || node.closest(FIELD) || node.closest(".ant-form-item, label")?.querySelector(FIELD);
        const field=target?.closest(".ant-select") || target;
        return field && fields().includes(field) ? field : null;
      };
      const finish=element=>{resolvePick(element);pickerCleanup?.();};
      const show=target=>{if(!target){highlight.style.display="none";return;}const r=target.getBoundingClientRect();Object.assign(highlight.style,{display:"block",left:r.left+"px",top:r.top+"px",width:r.width+"px",height:r.height+"px"});};
      const move=event=>show(targetOf(event.target));
      const focus=event=>show(targetOf(event.target));
      const hold=event=>{if(targetOf(event.target)){event.preventDefault();event.stopImmediatePropagation();}};
      const choosePick=event=>{const target=targetOf(event.target);if(!target)return;event.preventDefault();event.stopImmediatePropagation();finish(target);};
      const key=event=>{
        if(event.key==="Escape"){event.preventDefault();event.stopImmediatePropagation();finish(null);}
        else if(event.key==="Enter")choosePick(event);
      };
      const listeners=[["mousemove",move],["focusin",focus],["pointerdown",hold],["mousedown",hold],["pointerup",hold],["mouseup",hold],["click",choosePick],["keydown",key]];
      pickerCleanup=()=>{pickerCleanup=null;host.remove();highlight.remove();for(const [name,listener]of listeners)document.removeEventListener(name,listener,true);resolvePick(null);};
      for(const [name,listener]of listeners)document.addEventListener(name,listener,true);
    });
  }
  async function pick() {
    const target=await pickElement("field");
    if(!target){await manager();return;}
    try{await editor(target);}catch(error){await manager();status(error.message,true);}
  }
  // One run at a time across built-in autofill, saved fields, single tests, and flows.
  function acquire() {
    if (busy || autofillSession) throw new Error("Autofill is already running. Wait for it to finish.");
    busy = true; stopRequested = false;
    return { release() { busy = false; }, async nested(work) { busy = false; nestedRun = true; try { return await work(); } finally { busy = true; nestedRun = false; } } };
  }
  function requestStop() { stopRequested = true; }
  function checkStop() { if (stopRequested) throw new Error("Stopped by you."); }
  async function fillOne(rule) { const run = acquire(); try { await fill(rule); } finally { run.release(); } }
  function runBar(label) {
    const host=el("div",undefined,document.body);host.dataset.fepTools="true";
    host.style.cssText="position:fixed;top:16px;left:50%;transform:translateX(-50%);z-index:2147483647";
    const root=host.attachShadow({mode:"open"});
    el("style",`div{display:flex;align-items:center;gap:12px;max-width:calc(100vw - 32px);background:#242529;color:#fafafa;border-radius:12px;padding:8px 8px 8px 16px;font:500 13px/1.4 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;box-shadow:0 8px 30px #0004}button{font:inherit;min-height:32px;padding:4px 14px;border-radius:7px;border:1px solid #6d7078;background:#3b3d42;color:#fff;cursor:pointer}button:focus-visible{outline:2px solid #a9bccb;outline-offset:2px}`,root);
    const box=el("div",undefined,root),text=el("span",label,box);text.setAttribute("role","status");
    const stop=el("button","Stop",box);stop.type="button";
    const halt=()=>{requestStop();text.textContent="Stopping after this step…";stop.disabled=true;};
    stop.addEventListener("click",halt);
    return {update(value){if(!stopRequested)text.textContent=value;},remove(){host.remove();}};
  }
  async function fillSaved({ silent = false } = {}) {
    if (busy || autofillSession) { if(!silent)status("Autofill is already running."); return; }
    busy=true;
    try {
      const paused=await isPaused();
      const applicable=(await activeRules()).filter(rule=>rule.mode!=="skip");
      const results=[], waiting=[...applicable];
      // Saved order, except that a field which is not ready yet lets the others go first.
      for(let patience=6;waiting.length;){
        const ready=waiting.find(rule=>probe(rule).element);
        if(!ready && results.length && patience-->0){await wait(200);continue;}
        const rule=ready || waiting[0];
        waiting.splice(waiting.indexOf(rule),1);
        try{await fill(rule);results.push({name:rule.name,ok:true});}catch(error){results.push({name:rule.name,ok:false,error:error.message});}
      }
      if(!silent || results.some(item=>!item.ok)){
        const body=modal("Custom autofill results",applicable.length ? `${results.filter(item=>item.ok).length} of ${results.length} fields filled.` : paused ? "Customizations are paused. Resume them in Customize this page." : "No enabled rules match this page and environment.");
        for(const item of results)el("p",`${item.ok?"✓":"✗"} ${item.name}${item.ok?"":": "+item.error}`,body);
        button("Manage custom fields",body,manager,true);
      }
      return results;
    } finally {busy=false;}
  }
  async function beginAutofill() {
    if (autofillSession || busy) throw new Error("Autofill is already running. Wait for it to finish.");
    if (!nestedRun) stopRequested = false;
    autofillSession = { rules: [], applied: new Set(), prepared: new Map(), skipped: new Set(), skippedCount: 0, inserted: 0 };
    try { autofillSession.rules = await activeRules(); }
    catch (error) { autofillSession = null; throw error; }
  }
  async function applyRule(rule) {
    try {
      // A generated value is chosen once per run, even when a built-in step retries.
      if (!autofillSession.prepared.has(rule.id)) autofillSession.prepared.set(rule.id, rule.mode === "generate" && rule.locator.type !== "dropdown" ? { ...await prepare(rule), mode: undefined } : rule);
      await fill(autofillSession.prepared.get(rule.id)); autofillSession.applied.add(rule.id);
    }
    catch (error) { throw new Error(`Custom field “${rule.name}”: ${error.message}`); }
  }
  async function beforeField(target) {
    if (!autofillSession || !target) return false;
    checkStop();
    const field = target.closest(".ant-select") || target;
    // Newly added fields enter the sequence before the next built-in field
    // below them, rather than being left to an end-of-run override pass.
    const predecessors = autofillSession.rules.filter(rule => {
      if (rule.mode === "skip" || autofillSession.applied.has(rule.id)) return false;
      let candidate;
      try { candidate = resolve(rule); } catch (_) { return false; }
      return candidate !== field && !!(candidate.compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING);
    }).sort((a, b) => resolve(a).compareDocumentPosition(resolve(b)) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
    for (const rule of predecessors) { await applyRule(rule); autofillSession.inserted += 1; checkStop(); }
    const matching = autofillSession.rules.filter(rule => targetsField(rule, field));
    if (matching.length > 1) throw new Error("Multiple saved rules match this field. Disable the duplicate rule before autofilling.");
    if (!matching.length) return false;
    if (matching[0].mode === "skip") {
      if (candidates(matching[0].locator).length !== matching[0].locator.count) throw new Error(`Custom field “${matching[0].name}”: its matches on this page changed. Pick it again.`);
      autofillSession.skipped.add(matching[0].name);
      autofillSession.skippedCount += 1;
      return true;
    }
    await applyRule(matching[0]);
    return true;
  }
  async function finishAutofill() {
    if (!autofillSession) return;
    // Only new fields after the final built-in step remain. Fields overridden
    // during the workflow are never replayed here.
    let patience = 3;
    for (;;) {
      checkStop();
      const remaining = autofillSession.rules.filter(rule => rule.mode !== "skip" && !autofillSession.applied.has(rule.id));
      if (!remaining.length) return { missing: [] };
      const rule = remaining.find(item => !probe(item).missing);
      if (rule) { await applyRule(rule); autofillSession.inserted += 1; continue; }
      // A field filled just now may still be revealing the next one.
      if (autofillSession.inserted && patience-- > 0) { await wait(150); continue; }
      // Fields this run never showed (for example finance-only) are reported, not treated as a failure.
      return { missing: remaining.map(item => item.name) };
    }
  }
  function endAutofill() {
    const ended = autofillSession;
    autofillSession = null;
    return ended ? { skippedNames: Array.from(ended.skipped), skippedCount: ended.skippedCount, inserted: ended.inserted } : {};
  }
  const describeValue = rule => {
    if (rule.mode === "skip") return "Left alone";
    if (rule.mode !== "generate") {
      if (["checkbox", "radio"].includes(rule.locator.type)) return rule.value === "true" ? "Ticked" : "Not ticked";
      return rule.value === "" ? "(empty)" : String(rule.value);
    }
    const spec = rule.generate || {};
    return "Generated: " + ({ name:"test name", mobile:"mobile number", email:"email", pan:"PAN", number:`number ${spec.min}–${spec.max}`, text:`“${spec.template}”`,
      date: !Number(spec.days) ? "today’s date" : `${Math.abs(spec.days)} days ${spec.days > 0 ? "from now" : "ago"}`, first:"first option", last:"last option", random:"random option" }[spec.kind] || "value");
  };
  async function manager() {
    const items=await rules();
    const body=modal("Custom Field Builder","Pick a field, save your value, and reuse it on matching pages. Saved values replace built-in defaults at each field’s turn, before dependent fields are filled. Rules stay in this browser. Avoid saving passwords or other secrets.");
    const actions=el("div",undefined,body);actions.className="actions";
    button("Pick a field on this page",actions,pick);
    button("Fill saved fields",actions,()=>fillSaved(),true);
    if(await isPaused()){const note=el("p","Customizations are paused, so autofill uses its built-in values. ",body);note.setAttribute("role","note");button("Resume customizations",body,async()=>{await setPaused(false);await manager();},true);}
    if(!items.length)el("p","No custom fields yet. Open the form you want to customize, then pick a field.",body);
    const cards=[];
    if(items.length>3){
      const filters=el("div",undefined,body);filters.className="filters";
      const query=input("Search saved fields",filters);query.type="search";query.placeholder="Name or value";
      const scope=el("label",undefined,filters);const only=el("input",undefined,scope);only.type="checkbox";scope.append("This page only");
      const apply=()=>{const text=query.value.trim().toLowerCase();for(const {card,rule}of cards)card.hidden=(only.checked && !matches(rule)) || !`${rule.name} ${describeValue(rule)}`.toLowerCase().includes(text);};
      filters.addEventListener("input",event=>{event.stopPropagation();apply();});
    }
    for(const rule of items){
      const card=el("div",undefined,body);card.className="rule";cards.push({card,rule});
      if(!rule.enabled)card.dataset.off="";
      const head=el("div",undefined,card);head.className="rule-head";
      el("strong",rule.name,head);
      const pill=el("span",rule.enabled?"On":"Off",head);pill.className=rule.enabled?"pill":"pill off";
      el("p",describeValue(rule),card).className="rule-value";
      el("p",`${matches(rule)?"This page":"Other page"} · ${rule.host==="*"?"All environments":rule.host}`,card).title=rule.path;
      const row=el("div",undefined,card);row.className="actions";
      button("Edit",row,()=>editor(null,rule),true);
      button(rule.enabled?"Disable":"Enable",row,async()=>{await setEnabled(rule.id,!rule.enabled);await manager();},true);
      if(rule.mode!=="skip")button("Test",row,async()=>{if(!matches(rule))throw new Error("Open a matching page before testing.");await fillOne(rule);status(`Filled: ${rule.name}`);},true).title="Fills this field now";
      button("Delete",row,async()=>{
        const confirmBody=modal("Delete custom field?",`Delete “${rule.name}”? This removes its saved value from this browser.`);
        const row=el("div",undefined,confirmBody);row.className="actions";
        button("Delete rule",row,async()=>{await removeRule(rule.id);await manager();});
        button("Keep rule",row,manager,true);
      },true);
    }
  }

  function report() {
    const body=modal("Feedback & feature requests","Share a bug, feature suggestion, or general feedback with Rahul through GitHub. You’ll review it on GitHub and click Submit new issue. A GitHub account is required; reports are public. Don’t include customer details, tokens, or payment information.");
    const category=select("Feedback type",body,[["Bug","Bug report"],["Feature","Feature suggestion"],["Feedback","General feedback"]],"Bug");
    const title=input("Short summary",body);title.maxLength=160;
    const area=select("Affected feature",body,[["Autofill","Autofill"],["Custom fields","Custom Field Builder"],["Payments","Pay Advance Payment"],["Documents","Documents"],["Survey / installation","Survey / installation"],["Other","Other"]],"Autofill");
    const steps=input("Steps to reproduce / proposed workflow",body,"","textarea");steps.maxLength=2500;
    const expected=input("Expected result / desired improvement",body,"","textarea");expected.maxLength=1500;
    const actual=input("Current behavior / problem to solve",body,"","textarea");actual.maxLength=2500;
    el("p",`Included context: extension ${chrome.runtime.getManifest().version}, ${location.hostname}, browser family. No page URLs, project IDs, field values, or request payloads are collected.`,body).className="muted";
    button("Review report on GitHub",body,()=>{
      if(!title.value.trim() || !steps.value.trim() || !expected.value.trim() || !actual.value.trim())throw new Error("Complete the summary, steps, expected result, and actual result.");
      const browser=/Edg\//.test(navigator.userAgent)?"Edge":/Chrome\//.test(navigator.userAgent)?"Chrome / Chromium":"Other";
      const text=`### Feedback type\n${category.value}\n\n### Feature\n${area.value}\n\n### Steps to reproduce / proposed workflow\n${steps.value.trim()}\n\n### Expected result\n${expected.value.trim()}\n\n### Actual result\n${actual.value.trim()}\n\n### Environment\n- Extension: ${chrome.runtime.getManifest().version}\n- Host: ${location.hostname}\n- Browser: ${browser}`;
      const url=new URL(`https://github.com/${REPO}/issues/new`);
      url.searchParams.set("template","bug_report.yml");url.searchParams.set("title",`[${category.value}] ${title.value.trim()}`);url.searchParams.set("report",text);url.searchParams.set("browser",browser);
      if (url.href.length > 8000) throw new Error("This report is too long to open on GitHub. Shorten it, then add more detail or attachments on GitHub.");
      window.open(url.href,"_blank","noopener,noreferrer");
      status("Review and submit the report in the GitHub tab. It has not been submitted by the extension.");
    });
  }
  globalThis.FepCustomTools=Object.freeze({manager,fillSaved,report,beginAutofill,beforeField,finishAutofill,endAutofill,runBar,
    // Shared with the page builder so both use the same rules, picker, and fill engine.
    engine:Object.freeze({rules,upsertRule,removeRule,updateRules,setEnabled,sameLocator,isPaused,setPaused,matches,pagePattern,fields,typeOf,labelOf,describe,describeTarget,describeValue,candidates,targetsField,sameRadioGroup,probe,fill,fillOne,generate,readOptions,pickElement,clickControl,textOf,acquire,checkStop,friendlyError}),
    ui:Object.freeze({modal,close,el,input,select,button,status,friendlyLabel})});
})();
