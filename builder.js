// Page builder: choose what autofill does with each field, and build flows
// (fill, click, wait, built-in autofill) that run from the panel or from a button
// placed on the page. Field settings are ordinary custom-field rules, so they go
// through the same engine as every built-in step.
(function () {
  "use strict";
  const FLOWS_KEY = "fep-flows-v1";
  const FORMAT = "fep-customizations";
  const { engine, ui, runBar } = globalThis.FepCustomTools;
  const { el } = ui;
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const RISKY = /\b(save|submit|pay|send|delete|remove|confirm|approve|reject|cancel|complete|generate|verify)\b/i;
  const LIMITS = { bytes: 500000, rules: 500, flows: 100, steps: 50, text: 2000 };
  const GENERATORS = [["name", "Test name"], ["mobile", "Test mobile number"], ["email", "Test email"], ["pan", "Test PAN"], ["number", "Number in a range"], ["date", "Date from today"], ["text", "Text with changing parts"]];
  const PICKS = [["first", "First available option"], ["last", "Last available option"], ["random", "Random option"]];
  let config = { environment: () => "unknown", toast: () => {}, builtIns: () => [], runBuiltIn: null };
  let flows = [], drawer = null;

  // ── Validation (used for imports and for anything read back from storage) ──
  const text = (value, max = 200) => typeof value === "string" && value.length <= max;
  const oneOf = (value, list) => list.includes(value);
  function cleanLocator(locator, types) {
    if (!locator || !text(locator.value, 200) || !locator.value || !oneOf(locator.type, types)) return null;
    const kinds = ["click", "anchor"].includes(locator.type) ? ["data-testid", "text", "id"] : ["data-testid", "name", "label", "id", "placeholder"];
    if (!oneOf(locator.kind, kinds) || !Number.isInteger(locator.count) || !Number.isInteger(locator.occurrence) ||
      locator.count < 1 || locator.count > 500 || locator.occurrence < 0 || locator.occurrence >= locator.count) return null;
    const { kind, value, type, count, occurrence } = locator;
    return { kind, value, type, count, occurrence };
  }
  function validPath(path) {
    return text(path, 300) && path.startsWith("/") && !/[?#\s]|\*\*/.test(path) && path.split("*").length <= 11;
  }
  const validHost = host => host === "*" || (text(host, 100) && /^[\w.-]+$/.test(host));
  function cleanGenerate(spec, type) {
    if (!spec || typeof spec !== "object") return null;
    if (type === "dropdown") return oneOf(spec.kind, PICKS.map(item => item[0])) ? { kind: spec.kind } : null;
    if (type === "date" && spec.kind !== "date") return null;
    switch (spec.kind) {
      case "name": case "mobile": case "email": case "pan": return { kind: spec.kind };
      case "number": { const min = Number(spec.min), max = Number(spec.max); return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max ? { kind: "number", min, max } : null; }
      case "date": { const days = Number(spec.days); return Number.isInteger(days) && Math.abs(days) <= 36500 ? { kind: "date", days, format: oneOf(spec.format, ["DD-MM-YYYY", "DD/MM/YYYY", "YYYY-MM-DD"]) ? spec.format : "DD-MM-YYYY" } : null; }
      case "text": return text(spec.template, 500) && spec.template ? { kind: "text", template: spec.template } : null;
      default: return null;
    }
  }
  const FIELD_TYPES = ["text", "dropdown", "date", "checkbox", "radio"];
  function cleanSetting(item, allowSkip) {
    const locator = cleanLocator(item?.locator, FIELD_TYPES);
    if (!locator) return null;
    if (item.mode === "skip") return allowSkip ? { locator, value: "", mode: "skip" } : null;
    if (item.mode === "generate") {
      const generate = ["checkbox", "radio"].includes(locator.type) ? null : cleanGenerate(item.generate, locator.type);
      return generate && { locator, value: "", mode: "generate", generate };
    }
    if (item.mode !== undefined && item.mode !== "value") return null;
    return text(item.value, LIMITS.text) ? { locator, value: item.value } : null;
  }
  function cleanRule(item) {
    const setting = cleanSetting(item, true);
    if (!setting || !text(item.name) || !item.name || !validHost(item.host) || !validPath(item.path)) return null;
    return { id: crypto.randomUUID(), name: item.name, host: item.host, path: item.path, enabled: item.enabled !== false, ...setting };
  }
  function cleanStep(step) {
    if (step?.type === "fill") { const setting = cleanSetting(step, false); return setting && text(step.label) ? { type: "fill", label: step.label, ...setting } : null; }
    if (step?.type === "click") { const locator = cleanLocator(step.locator, ["click"]); return locator && text(step.label) ? { type: "click", label: step.label, locator } : null; }
    if (step?.type === "wait") {
      if (text(step.appear, 200) && step.appear.trim()) return { type: "wait", appear: step.appear.trim() };
      return Number(step.seconds) >= 0.5 && Number(step.seconds) <= 60 ? { type: "wait", seconds: Number(step.seconds) } : null;
    }
    if (step?.type === "builtin") return oneOf(step.run, ["lead", "details", "nonfinance"]) ? { type: "builtin", run: step.run } : null;
    return null;
  }
  function cleanFlow(flow, id) {
    if (!flow || !text(flow.name, 60) || !flow.name.trim() || !validHost(flow.host) || !validPath(flow.path) || !Array.isArray(flow.steps) || flow.steps.length > LIMITS.steps) return null;
    const steps = flow.steps.map(cleanStep);
    if (steps.includes(null)) return null;
    let button = null;
    if (flow.button) {
      const anchor = cleanLocator(flow.button.anchor, ["anchor"]);
      if (!anchor) return null;
      button = { anchor, position: flow.button.position === "before" ? "before" : "after" };
    }
    return { id: id || crypto.randomUUID(), name: flow.name.trim(), host: flow.host, path: flow.path, enabled: flow.enabled !== false, inPanel: flow.inPanel !== false, button, steps };
  }

  // ── Flow storage: kept in memory so page updates never wait for storage ──
  function readFlows(stored) {
    return (Array.isArray(stored) ? stored : []).map(flow => typeof flow?.id === "string" ? cleanFlow(flow, flow.id) : null).filter(Boolean);
  }
  async function loadFlows() { flows = readFlows((await chrome.storage.local.get(FLOWS_KEY))[FLOWS_KEY]); return flows; }
  let updating = Promise.resolve();
  function updateFlows(change) {
    const work = async () => { const next = change(await loadFlows()); await chrome.storage.local.set({ [FLOWS_KEY]: next }); flows = next; place(); return next; };
    const result = updating.then(work, work);
    updating = result.catch(() => {});
    return result;
  }
  const saveFlow = flow => updateFlows(items => items.some(item => item.id === flow.id) ? items.map(item => item.id === flow.id ? flow : item) : [...items, flow]);
  const flowsForPage = () => flows.filter(flow => flow.enabled && flow.inPanel && engine.matches(flow));

  // ── Running a flow ──
  const builtInName = run => ({ lead: "Fill Lead", details: "Auto Fill Details / Finance", nonfinance: "Non Finance" })[run];
  function describeStep(step) {
    if (step.type === "fill") return `Fill “${step.label}” · ${engine.describeValue(step)}`;
    if (step.type === "click") return `Click “${step.label}”`;
    if (step.type === "wait") return step.appear ? `Wait until “${step.appear}” appears` : `Wait ${step.seconds} second${step.seconds === 1 ? "" : "s"}`;
    return `Run built-in autofill: ${builtInName(step.run)}`;
  }
  async function pause(ms, flow) {
    const until = performance.now() + ms;
    do { engine.checkStop(); if (!engine.matches(flow)) throw new Error("The page changed, so the flow stopped."); await wait(Math.min(150, Math.max(0, until - performance.now()))); } while (performance.now() < until);
  }
  // Pages load in stages: keep looking for a few seconds before giving up.
  async function locate(target, flow, seconds) {
    const until = performance.now() + seconds * 1000;
    for (;;) {
      const result = engine.probe(target);
      if (result.element) return result.element;
      if (performance.now() >= until) throw new Error(result.missing ? "It is not available on this page right now." : "It now matches a different number of items on this page. Pick it again.");
      await pause(150, flow);
    }
  }
  // Only the page counts. The extension's own messages can repeat the awaited text.
  function pageText() {
    return Array.from(document.body.children).filter(node => !node.matches('[data-fep-tools], [id^="fep-"]'))
      .map(node => node.innerText || "").join(" ").replace(/\s+/g, " ").toLowerCase();
  }
  async function runStep(step, flow, run) {
    if (step.type === "wait") {
      if (!step.appear) { await pause(step.seconds * 1000, flow); return; }
      const wanted = step.appear.toLowerCase(), until = performance.now() + 30000;
      while (!pageText().includes(wanted)) {
        if (performance.now() >= until) throw new Error("It did not appear within 30 seconds.");
        await pause(200, flow);
      }
      return;
    }
    if (step.type === "builtin") {
      const item = config.builtIns().find(entry => entry.key === step.run);
      if (!item) throw new Error("This built-in autofill is not available on this page right now.");
      const outcome = await run.nested(() => config.runBuiltIn(item));
      if (!outcome.ok) throw new Error(outcome.error);
      return;
    }
    const target = { ...step, id: "step", name: step.label, host: flow.host, path: flow.path };
    const element = await locate(target, flow, step.type === "click" ? 10 : 6);
    if (step.type === "fill") { await engine.fill(target); return; }
    // The label is checked again at the moment of clicking: a button that now says
    // something consequential is not the one that was chosen.
    const label = engine.textOf(element);
    if (label !== step.label && RISKY.test(label)) throw new Error(`This button now says “${label}”. Pick it again if you still want to click it.`);
    engine.clickControl(element);
    await wait(250);
  }
  const isLive = () => !["uat", "qa", "staging", "local"].includes(config.environment());
  function confirmLive(flow, steps) {
    if (!isLive() || !steps.some(step => ["click", "builtin"].includes(step.type))) return Promise.resolve(true);
    return new Promise(resolve => {
      let answer = false;
      const body = ui.modal(`Run “${flow.name}” on live data?`, "This is not a test environment. These steps can save or submit real records.", { onClose: () => resolve(answer) });
      const list = el("ol", undefined, body);
      for (const step of steps) el("li", describeStep(step), list);
      const actions = el("div", undefined, body); actions.className = "actions";
      ui.button("Run on live data", actions, () => { answer = true; ui.close(); }).classList.add("danger");
      ui.button("Cancel", actions, () => ui.close(), true);
    });
  }
  async function run(flow, steps = flow.steps) {
    if (!steps.length) { config.toast("Nothing to run", false, "Add a step to this flow first."); return { ok: false }; }
    if (!engine.matches(flow)) { config.toast("Wrong page for this flow", false, "Open a page this flow was made for, then run it again."); return { ok: false }; }
    if (!await confirmLive(flow, steps)) return { ok: false, cancelled: true };
    let session, bar, index = 0;
    try {
      session = engine.acquire();
      bar = runBar(`${flow.name} · starting`);
      for (; index < steps.length; index++) {
        engine.checkStop();
        bar.update(`${flow.name} · step ${index + 1} of ${steps.length}`);
        if (!engine.matches(flow)) throw new Error("The page changed, so the flow stopped.");
        await runStep(steps[index], flow, session);
        if (index < steps.length - 1) await wait(150);
      }
      config.toast(`${flow.name} finished`, true, `${steps.length} step${steps.length === 1 ? "" : "s"} done. Check the page before you continue.`);
      return { ok: true };
    } catch (error) {
      const message = engine.friendlyError(error);
      config.toast(bar ? `${flow.name} stopped at step ${index + 1}` : "Could not start", false, bar ? `${describeStep(steps[index])}: ${message}` : message);
      return { ok: false, step: index, error: message };
    } finally { bar?.remove(); session?.release(); }
  }

  // ── Buttons on the page ──
  // Each lives in its own shadow root, so built-in steps that look for a button by
  // its text (Save, Clear, Complete) can never find one a user has added.
  const placed = new Map();
  function place() {
    const wanted = flows.filter(flow => flow.enabled && flow.button && engine.matches(flow));
    for (const [id, entry] of placed) {
      if (wanted.some(flow => flow.id === id && JSON.stringify(flow) === entry.signature)) continue;
      entry.host.remove(); placed.delete(id);
    }
    for (const flow of wanted) {
      let entry = placed.get(flow.id);
      if (entry?.host.isConnected) continue;
      const anchor = engine.probe({ locator: flow.button.anchor }).element;
      if (!anchor) continue;
      if (!entry) { entry = { host: pageButton(flow), signature: JSON.stringify(flow), times: [] }; placed.set(flow.id, entry); }
      // If the page keeps removing it, stop putting it back.
      const now = Date.now();
      entry.times = entry.times.filter(time => now - time < 10000);
      if (entry.times.length >= 15) continue;
      entry.times.push(now);
      anchor.insertAdjacentElement(flow.button.position === "before" ? "beforebegin" : "afterend", entry.host);
    }
  }
  function pageButton(flow) {
    const host = document.createElement("span");
    host.dataset.fepTools = "true"; host.dataset.fepFlow = flow.id;
    host.style.cssText = "display:inline-block;vertical-align:middle;margin:0 8px";
    const root = host.attachShadow({ mode: "open" });
    el("style", 'button{padding:8px 14px;border:1px solid #303236;border-radius:7px;cursor:pointer;font:500 12px/1.2 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#fff;background:#242528;white-space:nowrap}button:hover{background:#3c3e43}button:disabled{opacity:.5}button:focus-visible{outline:2px solid #647789;outline-offset:2px}', root);
    const button = el("button", flow.name, root); button.type = "button";
    button.addEventListener("click", async () => { button.disabled = true; try { await run(flow); } finally { button.disabled = false; } });
    for (const name of ["click", "mousedown", "mouseup", "pointerdown", "pointerup", "keydown"]) host.addEventListener(name, event => event.stopPropagation());
    return host;
  }

  // ── Drawer ──
  const CSS = `:host{font:12px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#242529;color-scheme:light}*{box-sizing:border-box}[hidden]{display:none!important}
.drawer{position:fixed;top:0;bottom:0;right:0;width:400px;max-width:100vw;display:flex;flex-direction:column;background:#fcfcfc;border-left:1px solid #d5d6d9;box-shadow:-12px 0 40px #0000001a}.drawer.left{right:auto;left:0;border-left:0;border-right:1px solid #d5d6d9;box-shadow:12px 0 40px #0000001a}
header{padding:16px 16px 0;border-bottom:1px solid #e3e4e6}.title{display:flex;align-items:center;gap:6px}h2{flex:1;margin:0;font-size:16px;font-weight:650;letter-spacing:-.3px}h3{margin:18px 0 6px;font-size:12px;font-weight:650}p{margin:6px 0;color:#5f6268;overflow-wrap:anywhere}.where{margin:2px 0 8px;font-size:11px}.badge{font-size:11px;font-weight:650;padding:2px 7px;border-radius:4px;background:#eff0f1;color:#575960}.badge.live{background:#fef3f2;color:#b42318}
.tabs{display:flex;gap:4px}.tabs button{background:none;border:0;border-bottom:2px solid transparent;border-radius:0;color:#5f6268;padding:8px 10px}.tabs button[aria-selected=true]{color:#242529;border-color:#242529}
main{flex:1;overflow:auto;padding:12px 16px 24px;overscroll-behavior:contain}footer{border-top:1px solid #e3e4e6;padding:10px 16px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}footer [role=status]{flex:1 1 100%;overflow-wrap:anywhere}footer:has([role=status]:empty){display:none}.ok{color:#166534}.bad{color:#b42318}
button{font-family:inherit;font-size:12px;font-weight:500;line-height:1.4;min-height:32px;padding:5px 12px;border:1px solid #242529;border-radius:7px;background:#242529;color:#fff;cursor:pointer}button:hover:not(:disabled){background:#3c3e43}button:disabled{opacity:.45;cursor:default}button.quiet{background:#fff;border-color:#c9cbd0;color:#3a3c42}button.quiet:hover:not(:disabled){background:#f0f0f2}button.icon{padding:5px 9px}:focus-visible{outline:2px solid #647789;outline-offset:2px}
label{display:block;margin-top:10px;font-size:11px;font-weight:550;color:#4d5057}input,select,textarea{display:block;width:100%;margin-top:4px;padding:7px 9px;min-height:32px;font-family:inherit;font-size:12px;line-height:1.4;color:#242529;background:#fff;border:1px solid #8b8e95;border-radius:7px}textarea{min-height:70px;resize:vertical}input[type=checkbox],input[type=radio]{display:inline-block;width:auto;min-height:0;margin:0 7px 0 0;vertical-align:middle}label.check{font-size:12px;font-weight:400;color:#242529;padding:4px 0;margin-top:4px}
.row{border:1px solid #e1e2e5;border-radius:9px;background:#fff;margin-bottom:6px}.row.open{border-color:#8b8e95}.row-head{display:flex;align-items:center;gap:8px;width:100%;min-height:46px;padding:6px 12px;border:0;border-radius:9px;background:none;color:#242529;text-align:left}.row-head:hover:not(:disabled){background:#f5f5f6}.row-head span{flex:1;min-width:0;overflow-wrap:anywhere}.row-head strong{display:block;font-weight:600}.row-head small{display:block;font-size:11px;font-weight:400;color:#5f6268}.row-head .set{color:#166534}.row-body{padding:0 12px 12px}
.choices{display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;margin:0;padding:0;border:0}.choices legend{padding:0;font-size:11px;font-weight:550;color:#4d5057}.actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}.note{background:#f3f4f5;border-radius:8px;padding:10px 12px;margin:0 0 12px}.warn{background:#fff8eb;color:#7a4a06}.pair{display:grid;grid-template-columns:1fr 1fr;gap:0 10px}
ol.steps{list-style:none;margin:0;padding:0}.step-head{display:flex;gap:8px;align-items:flex-start;padding:10px 12px 0}.step-head b{flex:0 0 20px;height:20px;border-radius:50%;background:#eff0f1;text-align:center;font-size:11px;line-height:20px}.step-head span{flex:1;overflow-wrap:anywhere}.step .actions{padding:0 12px 10px;margin-top:8px}.step .actions button{padding:4px 9px}details{margin-top:12px}summary{cursor:pointer;font-weight:550;padding:4px 0}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}`;

  function button(label, parent, action, quiet = true) {
    const node = el("button", label, parent); node.type = "button";
    if (quiet) node.className = "quiet";
    node.addEventListener("click", async () => {
      node.disabled = true;
      try { await action(); } catch (error) { say(engine.friendlyError(error), true); } finally {
        node.disabled = false;
        // Disabling a button drops keyboard focus to the page, so Escape would stop working here.
        if (drawer && !drawer.picking && !drawer.root.activeElement && document.activeElement === document.body) {
          (node.isConnected ? node : drawer.tabs[drawer.tab] || drawer.tabs.fields)?.focus();
        }
      }
    });
    return node;
  }
  function field(label, parent, value = "", tag = "input") {
    const node = el(tag, undefined, el("label", label, parent)); node.value = value; node.setAttribute("aria-label", label); return node;
  }
  function choice(label, parent, options, value) {
    const node = field(label, parent, "", "select");
    for (const [key, name] of options) { const option = el("option", name, node); option.value = key; }
    node.value = value; if (node.selectedIndex < 0) node.selectedIndex = 0;
    return node;
  }
  function check(label, parent, checked) {
    const wrapper = el("label", undefined, parent); wrapper.className = "check";
    const node = el("input", undefined, wrapper); node.type = "checkbox"; node.checked = checked; wrapper.append(label);
    return node;
  }
  function say(message, bad = false, undo) {
    if (!drawer) return;
    drawer.status.replaceChildren(message); drawer.status.className = bad ? "bad" : "ok";
    if (undo) { drawer.status.append(" "); button("Undo", drawer.status, undo); }
  }

  const outline = {
    show(element) {
      this.hide(); if (!element?.isConnected) return;
      element.scrollIntoView({ block: "nearest" });
      const box = element.getBoundingClientRect(), node = el("div", undefined, document.body);
      node.dataset.fepTools = "true";
      node.style.cssText = `position:fixed;pointer-events:none;z-index:2147483645;border:2px solid #4f6d86;background:#4f6d861a;border-radius:6px;left:${box.left - 3}px;top:${box.top - 3}px;width:${box.width + 6}px;height:${box.height + 6}px`;
      this.node = node;
    },
    hide() { this.node?.remove(); this.node = null; }
  };

  function open(tab = "fields") {
    closeDrawer(true);
    const host = el("div", undefined, document.body);
    host.dataset.fepTools = "true"; host.id = "fep-builder";
    host.style.cssText = "position:fixed;inset:0 0 0 auto;width:0;z-index:2147483646";
    const root = host.attachShadow({ mode: "open" });
    el("style", CSS, root);
    const panel = el("aside", undefined, root); panel.className = "drawer"; panel.setAttribute("role", "dialog"); panel.setAttribute("aria-labelledby", "builder-title");
    const header = el("header", undefined, panel), title = el("div", undefined, header); title.className = "title";
    el("h2", "Customize this page", title).id = "builder-title";
    const badge = el("span", config.environment().toUpperCase(), title); badge.className = isLive() ? "badge live" : "badge";
    drawer = { host, root, panel, dirty: false, tab, openRow: null, signature: "" };
    const side = button("⇄", title, () => { panel.classList.toggle("left"); }); side.classList.add("icon"); side.title = "Move to the other side"; side.setAttribute("aria-label", "Move to the other side");
    const closer = button("Close", title, () => leave(() => closeDrawer()));
    const where = el("p", "", header); where.className = "where"; drawer.where = where;
    const tabs = el("div", undefined, header); tabs.className = "tabs"; tabs.setAttribute("role", "tablist");
    drawer.tabs = {};
    for (const [key, name] of [["fields", "Fields"], ["flows", "Flows"], ["requests", "Requests"], ["share", "Share"]]) {
      const node = button(name, tabs, () => leave(() => { say(""); return show(key); })); node.className = ""; node.setAttribute("role", "tab"); drawer.tabs[key] = node;
    }
    drawer.main = el("main", undefined, panel);
    const footer = el("footer", undefined, panel); drawer.footer = footer;
    drawer.status = el("div", undefined, footer); drawer.status.setAttribute("role", "status");
    // Typing here must not trigger the page's own shortcuts or close its dialogs.
    host.addEventListener("keydown", event => {
      event.stopPropagation();
      if (event.key === "Escape") { event.preventDefault(); leave(() => closeDrawer()); }
    });
    for (const name of ["keyup", "keypress", "mousedown", "click", "focusin"]) host.addEventListener(name, event => event.stopPropagation());
    drawer.timer = setInterval(watch, 700);
    closer.focus();
    return show(tab);
  }
  function closeDrawer(quiet) {
    if (!drawer) return;
    clearInterval(drawer.timer); outline.hide(); drawer.host.remove(); drawer = null;
    if (!quiet) document.getElementById("fep-launcher")?.focus();
  }
  // Unsaved edits are only dropped after a clear answer.
  function leave(next) {
    if (!drawer?.dirty) return next();
    say("You have unsaved changes. ", true);
    button("Discard changes", drawer.status, () => { drawer.dirty = false; say(""); return next(); });
    button("Keep editing", drawer.status, () => say("")).focus();
  }
  const signature = () => location.pathname + "|" + engine.fields().map(engine.labelOf).join("|");
  function watch() {
    if (!drawer || drawer.dirty || drawer.openRow || drawer.editing || drawer.picking) return;
    if (drawer.path !== location.pathname || (drawer.tab === "fields" && signature() !== drawer.signature)) show(drawer.tab).catch(error => say(engine.friendlyError(error), true));
  }
  async function show(tab) {
    drawer.tab = tab; drawer.openRow = null; drawer.dirty = false; drawer.editing = false; drawer.path = location.pathname;
    drawer.where.textContent = location.pathname; outline.hide();
    for (const [key, node] of Object.entries(drawer.tabs)) node.setAttribute("aria-selected", String(key === (tab === "saved" ? "fields" : tab)));
    await { fields: showFields, flows: showFlows, requests: showRequests, share: showShare, saved: showSaved }[tab]();
  }
  async function pick(kind) {
    const current = drawer; current.picking = true; current.host.style.display = "none"; outline.hide();
    try { return await engine.pickElement(kind); }
    finally { current.host.style.display = ""; current.picking = false; }
  }

  // ── Value editor shared by page fields and flow steps ──
  function valueEditor(parent, { type, element, setting, allowBuiltIn, options }) {
    const modes = [...(allowBuiltIn ? [["builtin", "Built-in behaviour"]] : []), ["value", "My value"]];
    if (!["checkbox", "radio"].includes(type)) modes.push(["generate", type === "dropdown" ? "Choose for me" : "Generate"]);
    if (allowBuiltIn) modes.push(["skip", "Leave it alone"]);
    const group = el("fieldset", undefined, parent); group.className = "choices";
    el("legend", "What should happen?", group);
    const groupName = "mode-" + crypto.randomUUID();
    let mode = setting ? setting.mode || "value" : allowBuiltIn ? "builtin" : "value";
    for (const [key, name] of modes) {
      const wrapper = el("label", undefined, group); wrapper.className = "check";
      const radio = el("input", undefined, wrapper); radio.type = "radio"; radio.name = groupName; radio.checked = key === mode; wrapper.append(name);
      radio.addEventListener("change", () => { mode = key; draw(); });
    }
    const box = el("div", undefined, parent);
    let read = () => ({});
    function draw() {
      box.replaceChildren();
      if (mode === "builtin") { el("p", "Autofill uses its own default here, if it has one.", box); read = () => ({}); return; }
      if (mode === "skip") { el("p", "Autofill will not touch this field. If later fields depend on it, fill it yourself first or the run may stop there.", box); read = () => ({ value: "" }); return; }
      if (mode === "generate") {
        const spec = setting?.generate || {};
        if (type === "dropdown") { const node = choice("Option to choose", box, PICKS, spec.kind); read = () => ({ value: "", generate: { kind: node.value } }); return; }
        const kind = choice("Generate", box, type === "date" ? GENERATORS.filter(item => item[0] === "date") : GENERATORS, spec.kind);
        const extra = el("div", undefined, box); let collect = () => ({});
        const drawExtra = () => {
          extra.replaceChildren();
          if (kind.value === "number") {
            const pair = el("div", undefined, extra); pair.className = "pair";
            const min = field("From", pair, spec.min ?? 1), max = field("To", pair, spec.max ?? 100); min.type = max.type = "number";
            collect = () => { if (!min.value.trim() || !max.value.trim()) throw new Error("Enter both ends of the number range."); return { min: Number(min.value), max: Number(max.value) }; };
          } else if (kind.value === "date") {
            const days = field("Days from today (0 is today, -7 is a week ago)", extra, spec.days ?? 0); days.type = "number";
            const format = type === "date" ? null : choice("Date format", extra, ["DD-MM-YYYY", "DD/MM/YYYY", "YYYY-MM-DD"].map(item => [item, item]), spec.format);
            collect = () => ({ days: Number(days.value), format: format?.value });
          } else if (kind.value === "text") {
            const template = field("Text", extra, spec.template ?? "Test {name} {random}");
            el("p", "{name} is your name, {random} is 5 letters, {number} is 4 digits, {today} is today’s date.", extra);
            collect = () => ({ template: template.value });
          } else { el("p", { name: "“Test” plus your name from Settings, or random letters.", mobile: "10 digits starting with 4 or 5, so it never reaches a real person.", email: "A new example.com address each time.", pan: "A correctly formatted test PAN." }[kind.value], extra); collect = () => ({}); }
        };
        kind.addEventListener("change", drawExtra); drawExtra();
        read = () => {
          const generate = cleanGenerate({ kind: kind.value, ...collect() }, type);
          if (!generate) throw new Error(kind.value === "number" ? "Enter whole numbers, with the first no larger than the second." : kind.value === "date" ? "Enter a whole number of days." : "Enter the text to generate.");
          return { value: "", generate };
        };
        return;
      }
      if (type === "radio") {
        const node = choice("Option to select", box, options.map((option, index) => [String(index), option.label]), String(Math.max(0, options.findIndex(option => option.current))));
        read = () => ({ value: "true", radio: options[Number(node.value)].element }); return;
      }
      if (type === "checkbox") { const node = choice("Set it to", box, [["true", "Ticked"], ["false", "Not ticked"]], setting?.value || "true"); read = () => ({ value: node.value }); return; }
      const current = !element ? "" : element.matches("select") ? element.selectedOptions[0]?.textContent : element.matches(".ant-select") ? element.querySelector(".ant-select-selection-item")?.textContent : element.value;
      const start = setting && !setting.mode ? setting.value : (current || "").trim();
      const node = field(type === "dropdown" ? "Option text" : "Value", box, start, element?.matches("textarea") ? "textarea" : "input");
      if (type === "date") node.type = "date";
      if (type === "dropdown" && element) {
        const listBox = el("div", undefined, box);
        const load = async () => {
          const names = await engine.readOptions(element);
          listBox.replaceChildren();
          if (!names.length) { el("p", "No options are loaded yet. Fill the fields above it first, or type the option exactly as shown.", listBox); return; }
          const list = choice("Options on this page", listBox, [["", "Choose an option…"], ...names.map(name => [name, name])], names.includes(node.value) ? node.value : "");
          list.addEventListener("change", () => { if (list.value) node.value = list.value; });
        };
        if (element.matches("select")) load(); else { button("Show options", el("div", undefined, listBox), load); listBox.firstChild.className = "actions"; }
      }
      read = () => { if (type === "dropdown" && !node.value.trim()) throw new Error("Choose or type an option."); if (node.value.length > LIMITS.text) throw new Error("This value is too long."); return { value: node.value }; };
    }
    draw();
    return { read: () => ({ mode, ...read() }) };
  }
  function scopeEditor(parent, item) {
    const details = el("details", undefined, parent); el("summary", "Where it applies", details);
    const hosts = [[location.hostname, `This environment (${location.hostname})`], ["*", "All environments"]];
    if (item?.host && !hosts.some(([host]) => host === item.host)) hosts.push([item.host, item.host]);
    const host = choice("Environment", details, hosts, item?.host || location.hostname);
    const path = field("Page address (* stands for a changing ID)", details, item?.path || engine.pagePattern());
    return () => { const value = path.value.trim(); if (!validPath(value)) throw new Error("The page address must start with / and use single * for changing parts, without ? or #."); return { host: host.value, path: value }; };
  }

  // ── Fields tab ──
  function pageRows(rules) {
    const rows = [], seen = [];
    for (const element of engine.fields()) {
      const type = engine.typeOf(element);
      if (element.disabled || element.readOnly || element.classList.contains("ant-select-disabled")) continue;
      if (type === "radio" && seen.some(other => engine.sameRadioGroup(other, element))) continue;
      let options, label = engine.labelOf(element);
      if (type === "radio") {
        seen.push(element);
        options = engine.fields().filter(other => other === element || engine.sameRadioGroup(other, element)).map(other => ({ element: other, label: engine.labelOf(other) || other.value }));
        label = (element.closest(".ant-form-item")?.querySelector(".ant-form-item-label")?.textContent || element.closest("fieldset")?.querySelector("legend")?.textContent || "").trim() || options.map(option => option.label).join(" / ");
      }
      const matching = rules.filter(rule => engine.matches(rule) && engine.targetsField(rule, element));
      const rule = matching.find(item => item.enabled) || matching[0];
      if (options && rule) for (const option of options) option.current = engine.probe(rule).element === option.element;
      rows.push({ element, type, label: label || "Unnamed field", options, rule });
    }
    return rows;
  }
  async function showFields() {
    const rules = await engine.rules(), paused = await engine.isPaused();
    if (!drawer) return;
    const main = drawer.main; main.replaceChildren(); drawer.signature = signature();
    if (paused) {
      const note = el("div", "Customizations are paused. Autofill is using its built-in values.", main); note.className = "note warn";
      const actions = el("div", undefined, note); actions.className = "actions";
      button("Resume customizations", actions, async () => { await engine.setPaused(false); await show("fields"); say("Your customizations are on again."); });
    }
    const rows = pageRows(rules);
    if (!rows.length) { const note = el("div", "No fillable fields on this page yet. Open the form you want to customize; this list updates by itself.", main); note.className = "note"; }
    else el("p", "Choose a field to change what autofill does with it. Everything else keeps working as it does today.", main);
    const list = el("div");
    if (rows.length > 8) {
      const search = field("Search fields", main); search.type = "search";
      search.addEventListener("input", event => { event.stopPropagation(); for (const node of list.children) node.hidden = !node.dataset.name.includes(search.value.trim().toLowerCase()); });
    }
    main.append(list); if (rows.length > 8) list.style.marginTop = "10px";
    for (const row of rows) fieldRow(list, row);
    const absent = rules.filter(rule => engine.matches(rule) && !rows.some(row => row.rule?.id === rule.id));
    if (absent.length) {
      el("h3", "Saved, but not on this page now", main);
      for (const rule of absent) {
        const box = el("div", undefined, main); box.className = "row";
        const head = el("div", undefined, box); head.className = "step-head"; const copy = el("span", undefined, head);
        el("strong", rule.name, copy); el("p", engine.describeValue(rule) + (rule.enabled ? "" : " · Off"), copy);
        const actions = el("div", undefined, box); actions.className = "actions"; actions.style.padding = "0 12px 10px"; actions.style.marginTop = "0";
        button("Remove", actions, async () => { await engine.removeRule(rule.id); await show("fields"); say(`Removed “${rule.name}”. `, false, () => restore(rule)); });
      }
    }
    const more = el("div", undefined, main); more.className = "actions"; more.style.marginTop = "18px";
    button("All saved fields", more, () => leave(() => show("saved")));
    if (!paused) button("Pause customizations", more, async () => { await engine.setPaused(true); await show("fields"); say("Paused. Nothing was deleted."); });
  }
  async function restore(rule) { await engine.upsertRule(rule); await show("fields"); say(`Restored “${rule.name}”.`); }
  // Every saved field, including those made for other pages.
  async function showSaved() {
    const rules = await engine.rules(), paused = await engine.isPaused();
    if (!drawer) return;
    const main = drawer.main; main.replaceChildren();
    const top = el("div", undefined, main); top.className = "actions"; top.style.margin = "0 0 12px";
    button("Back to this page", top, () => leave(() => show("fields")));
    if (rules.some(rule => rule.enabled && engine.matches(rule))) button("Fill saved fields", top, () => leave(async () => { closeDrawer(true); await globalThis.FepCustomTools.fillSaved(); })).title = "Fills only your saved fields, without the built-in autofill";
    el("h3", "All saved fields", main);
    if (paused) el("div", "Customizations are paused, so autofill uses its built-in values.", main).className = "note warn";
    if (!rules.length) { el("div", "No saved fields yet. Go back and choose a field to customize.", main).className = "note"; return; }
    const list = el("div");
    if (rules.length > 3) {
      const query = field("Search saved fields", main); query.type = "search"; query.placeholder = "Name or value";
      const only = check("This page only", main, false);
      const apply = event => { event.stopPropagation(); for (const node of list.children) node.hidden = (only.checked && !node.dataset.here) || !node.dataset.name.includes(query.value.trim().toLowerCase()); };
      query.addEventListener("input", apply); only.addEventListener("change", apply);
    }
    main.append(list); list.style.marginTop = "10px";
    for (const rule of rules) savedRow(list, rule);
  }
  function savedRow(list, rule) {
    const here = engine.matches(rule), box = el("div", undefined, list); box.className = "row saved";
    box.dataset.name = `${rule.name} ${engine.describeValue(rule)}`.toLowerCase(); if (here) box.dataset.here = "true";
    const head = el("div", undefined, box); head.className = "step-head"; const copy = el("span", undefined, head);
    el("strong", rule.name, copy); el("p", engine.describeValue(rule), copy);
    el("p", `${here ? "This page" : "Other page"} · ${rule.host === "*" ? "All environments" : rule.host} · ${rule.enabled ? "On" : "Off"}`, copy).title = rule.path;
    const actions = el("div", undefined, box); actions.className = "actions"; actions.style.padding = "0 12px 10px"; actions.style.marginTop = "4px";
    button("Edit", actions, () => leave(() => editSaved(rule)));
    button(rule.enabled ? "Turn off" : "Turn on", actions, () => leave(async () => { await engine.setEnabled(rule.id, !rule.enabled); await show("saved"); }));
    if (here && rule.mode !== "skip") button("Fill now", actions, async () => { await engine.fillOne(rule); say(`Filled “${rule.name}”.`); });
    button("Delete", actions, () => leave(async () => { await engine.removeRule(rule.id); await show("saved"); say(`Deleted “${rule.name}”. `, false, async () => { await engine.upsertRule(rule); await show("saved"); say("Restored."); }); }));
  }
  function editSaved(rule) {
    const main = drawer.main; main.replaceChildren(); say(""); drawer.editing = true;
    const element = engine.matches(rule) ? engine.probe(rule).element : undefined;
    const body = el("div", undefined, main); body.addEventListener("input", () => { drawer.dirty = true; });
    const name = field("Name", body, rule.name); name.maxLength = 200;
    const gap = el("div", undefined, body); gap.style.height = "12px";
    // The saved spot stays the same, so a radio rule offers only its own option.
    const editor = valueEditor(body, { type: rule.locator.type, element, setting: rule, options: [{ label: rule.name, element, current: true }], allowBuiltIn: true });
    const scope = scopeEditor(body, rule), actions = el("div", undefined, body); actions.className = "actions"; actions.style.marginTop = "20px";
    button("Save", actions, async () => {
      if (!name.value.trim()) { name.focus(); throw new Error("Give the field a name."); }
      const { mode, radio, ...rest } = editor.read();
      if (mode === "builtin") {
        await engine.removeRule(rule.id); drawer.dirty = false; await show("saved");
        say(`“${rule.name}” uses built-in behaviour again. `, false, async () => { await engine.upsertRule(rule); await show("saved"); say("Restored."); }); return;
      }
      const next = { ...rule, ...scope(), name: name.value.trim(), ...rest };
      delete next.mode; if (mode !== "generate") delete next.generate; if (mode !== "value") next.mode = mode;
      // Saved off first: turning it on refuses a second active setting for the same spot.
      await engine.upsertRule({ ...next, enabled: false }); drawer.dirty = false;
      try { if (rule.enabled) await engine.setEnabled(rule.id, true); }
      catch (error) { await show("saved"); throw new Error(`Saved, but turned off. ${error.message}`); }
      await show("saved"); say(`Saved “${next.name}”.`);
    }, false);
    button("Back to saved fields", actions, () => leave(() => show("saved")));
    name.focus();
  }
  function fieldRow(list, row) {
    const box = el("div", undefined, list); box.className = "row"; box.dataset.name = row.label.toLowerCase();
    const head = el("button", undefined, box); head.type = "button"; head.className = "row-head"; head.setAttribute("aria-expanded", "false");
    const copy = el("span", undefined, head); el("strong", row.label, copy);
    const { rule } = row;
    let state = "Not customized";
    if (rule) {
      const radioChoice = row.type === "radio" && rule.mode !== "skip" ? row.options.find(option => option.current)?.label : null;
      state = (rule.mode ? "" : "Your value: ") + (radioChoice || engine.describeValue(rule)) + (rule.enabled ? "" : " · Off");
    }
    const small = el("small", state, copy); if (rule?.enabled) small.className = "set";
    const mark = el("i", "›", head); mark.style.fontStyle = "normal"; mark.setAttribute("aria-hidden", "true");
    const highlight = () => outline.show(row.element.closest(".ant-radio-group") || row.element);
    head.addEventListener("mouseenter", highlight); head.addEventListener("focus", highlight);
    head.addEventListener("mouseleave", () => outline.hide()); head.addEventListener("blur", () => outline.hide());
    head.addEventListener("click", () => leave(() => {
      const wasOpen = drawer.openRow === box;
      if (drawer.openRow) { drawer.openRow.querySelector(".row-body")?.remove(); drawer.openRow.classList.remove("open"); drawer.openRow.querySelector(".row-head").setAttribute("aria-expanded", "false"); drawer.openRow = null; }
      if (wasOpen) return;
      drawer.openRow = box; box.classList.add("open"); head.setAttribute("aria-expanded", "true");
      const body = el("div", undefined, box); body.className = "row-body";
      body.addEventListener("input", () => { drawer.dirty = true; });
      const editor = valueEditor(body, { ...row, setting: rule, allowBuiltIn: true });
      const scope = scopeEditor(body, rule);
      const build = () => {
        const { mode, radio, ...rest } = editor.read();
        if (mode === "builtin") return null;
        if (!row.element.isConnected) throw new Error("The page changed. Close this field and open it again.");
        const next = { ...(rule || {}), id: rule?.id || crypto.randomUUID(), name: rule?.name || row.label, ...scope(), enabled: true, locator: radio ? engine.describe(radio) : rule && row.type !== "radio" && engine.probe(rule).element === row.element ? rule.locator : engine.describe(row.element), ...rest };
        delete next.mode; if (mode !== "generate") delete next.generate; if (mode !== "value") next.mode = mode;
        return next;
      };
      const actions = el("div", undefined, body); actions.className = "actions";
      button("Save", actions, async () => {
        const next = build(); drawer.dirty = false;
        if (!next) {
          if (rule) await engine.removeRule(rule.id);
          await show("fields"); say(rule ? `“${row.label}” uses built-in behaviour again. ` : "Nothing to change.", false, rule && (() => restore(rule)));
          return;
        }
        // Another saved field for the same spot would stop the run, so replace it.
        await engine.updateRules(items => [...items.filter(item => item.id !== next.id && !(engine.sameLocator(item.locator, next.locator) && item.host === next.host && item.path === next.path)), next]);
        await show("fields"); say(`Saved “${row.label}”. `, false, () => rule ? restore(rule) : engine.removeRule(next.id).then(() => show("fields")).then(() => say("Undone.")));
      }, false);
      button("Try it now", actions, async () => {
        const next = build();
        if (!next || next.mode === "skip") throw new Error("There is nothing to fill with this choice.");
        await engine.fillOne({ ...next, host: "*", path: engine.pagePattern() }); say(`Filled “${row.label}”. This change is not saved yet.`);
      });
    }));
  }

  // ── Flows tab ──
  async function showFlows() {
    await loadFlows(); if (!drawer) return;
    const main = drawer.main; main.replaceChildren();
    el("p", "A flow is a list of steps that run in order when you click it. For example: open a tab, run the built-in autofill, then set one more field.", main);
    const top = el("div", undefined, main); top.className = "actions"; top.style.margin = "4px 0 14px";
    button("New flow", top, () => editFlow(null), false);
    const sorted = [...flows].sort((a, b) => Number(engine.matches(b)) - Number(engine.matches(a)));
    if (!sorted.length) el("div", "No flows yet.", main).className = "note";
    for (const flow of sorted) {
      const here = engine.matches(flow), box = el("div", undefined, main); box.className = "row flow";
      const head = el("div", undefined, box); head.className = "step-head"; const copy = el("span", undefined, head);
      el("strong", flow.name, copy);
      el("p", `${flow.steps.length} step${flow.steps.length === 1 ? "" : "s"} · ${here ? "This page" : "Other page"} · ${flow.enabled ? "On" : "Off"}${flow.button ? " · Button on page" : ""}`, copy).title = flow.path;
      const actions = el("div", undefined, box); actions.className = "actions"; actions.style.padding = "0 12px 10px"; actions.style.marginTop = "4px";
      if (here) button("Run", actions, async () => { const result = await run(flow); if (result.error) say(`Stopped at step ${result.step + 1}: ${result.error}`, true); else if (result.ok) say(`${flow.name} finished.`); }, false);
      button("Edit", actions, () => editFlow(flow));
      button(flow.enabled ? "Turn off" : "Turn on", actions, async () => { await saveFlow({ ...flow, enabled: !flow.enabled }); await show("flows"); });
      button("Copy", actions, async () => { await saveFlow({ ...flow, id: crypto.randomUUID(), name: `${flow.name} copy`.slice(0, 60), enabled: false }); await show("flows"); say("Copied. The copy is off until you turn it on."); });
      button("Delete", actions, async () => { await updateFlows(items => items.filter(item => item.id !== flow.id)); await show("flows"); say(`Deleted “${flow.name}”. `, false, async () => { await saveFlow(flow); await show("flows"); say("Restored."); }); });
    }
  }
  function editFlow(original) {
    const draft = original ? JSON.parse(JSON.stringify(original)) : { id: crypto.randomUUID(), name: "", host: location.hostname, path: engine.pagePattern(), enabled: true, inPanel: true, button: null, steps: [] };
    const main = drawer.main; main.replaceChildren(); outline.hide(); say(""); drawer.editing = true;
    const touch = () => { drawer.dirty = true; };
    const name = field("Flow name", main, draft.name); name.maxLength = 60; name.placeholder = "For example: Residential proposal"; name.addEventListener("input", touch);
    el("h3", "Steps", main);
    const list = el("ol", undefined, main); list.className = "steps";
    const editorBox = el("div", undefined, main);
    const add = el("div", undefined, main); add.className = "actions";
    const put = (step, index) => { if (index === undefined) { if (draft.steps.length >= LIMITS.steps) throw new Error(`A flow can have up to ${LIMITS.steps} steps.`); draft.steps.push(step); } else draft.steps[index] = step; touch(); editorBox.replaceChildren(); add.hidden = false; drawSteps(); };
    const panelFor = title => { editorBox.replaceChildren(); add.hidden = true; const box = el("div", undefined, editorBox); box.className = "row open"; const body = el("div", undefined, box); body.className = "row-body"; el("h3", title, body); return body; };
    const finish = (body, action) => { const row = el("div", undefined, body); row.className = "actions"; button("Keep step", row, action, false); button("Cancel", row, () => { editorBox.replaceChildren(); add.hidden = false; }); body.scrollIntoView({ block: "nearest" }); };
    const scope = {}; // filled below once the section exists

    async function fillStep(index) {
      const old = draft.steps[index]; let element, locator, label;
      if (old) { locator = old.locator; label = old.label; element = engine.probe({ locator }).element; }
      else { element = await pick("field"); if (!element) return; locator = engine.describe(element); label = engine.labelOf(element) || locator.value; }
      const body = panelFor(`Fill “${label.slice(0, 200)}”`);
      const editor = valueEditor(body, { type: locator.type, element, setting: old, options: [{ label, element, current: true }] });
      finish(body, () => {
        const { mode, radio, ...rest } = editor.read();
        put({ type: "fill", label: label.slice(0, 200), locator, ...rest, ...(mode === "generate" ? { mode } : {}) }, index);
      });
    }
    async function clickStep(index) {
      const element = await pick("click"); if (!element) return;
      const step = { type: "click", label: engine.textOf(element).slice(0, 120) || "Button", locator: engine.describeTarget(element, "click") };
      put(step, index);
      if (RISKY.test(step.label)) say(`“${step.label}” may save or submit data every time this flow runs.`, true);
    }
    function waitStep(index) {
      const old = draft.steps[index], body = panelFor("Wait");
      const kind = choice("Wait for", body, [["seconds", "A number of seconds"], ["appear", "Some text to appear on the page"]], old?.appear ? "appear" : "seconds");
      const box = el("div", undefined, body); let node;
      const draw = () => { box.replaceChildren(); node = kind.value === "seconds" ? field("Seconds", box, old?.seconds ?? 2) : field("Text to wait for (up to 30 seconds)", box, old?.appear ?? ""); if (kind.value === "seconds") { node.type = "number"; node.min = 0.5; node.max = 60; node.step = 0.5; } };
      kind.addEventListener("change", draw); draw();
      finish(body, () => { const step = cleanStep({ type: "wait", [kind.value]: kind.value === "seconds" ? Number(node.value) : node.value }); if (!step) throw new Error(kind.value === "seconds" ? "Enter 0.5 to 60 seconds." : "Enter the text to wait for."); put(step, index); });
    }
    function builtInStep(index) {
      const old = draft.steps[index], body = panelFor("Run built-in autofill"), here = config.builtIns();
      const options = here.length ? here.map(item => [item.key, item.label]) : [["details", builtInName("details")], ["lead", "Fill Lead"], ["nonfinance", "Non Finance"]];
      if (old && !options.some(([key]) => key === old.run)) options.push([old.run, builtInName(old.run)]);
      const node = choice("Which one", body, options, old?.run);
      el("p", "It uses your field settings for this page. On LE-TFR and net-metering pages the built-in autofill also saves each section.", body);
      finish(body, () => put({ type: "builtin", run: node.value }, index));
    }
    const editStep = index => ({ fill: fillStep, click: clickStep, wait: waitStep, builtin: builtInStep })[draft.steps[index].type](index);
    function drawSteps(focus) {
      list.replaceChildren();
      if (!draft.steps.length) el("li", "No steps yet. Add the first one below.", list).className = "note";
      draft.steps.forEach((step, index) => {
        const item = el("li", undefined, list); item.className = "row step";
        const head = el("div", undefined, item); head.className = "step-head"; el("b", String(index + 1), head);
        const copy = el("span", describeStep(step), head);
        if (step.type === "click" && RISKY.test(step.label)) { const note = el("p", "May save or submit data.", copy); note.className = "bad"; }
        const actions = el("div", undefined, item); actions.className = "actions";
        const move = (label, to) => { const node = button(label === "Move up" ? "↑" : "↓", actions, () => { [draft.steps[index], draft.steps[to]] = [draft.steps[to], draft.steps[index]]; touch(); drawSteps([to, label]); }); node.disabled = to < 0 || to >= draft.steps.length; node.title = label; node.setAttribute("aria-label", `${label}, step ${index + 1}`); node.dataset.move = label; return node; };
        move("Move up", index - 1); move("Move down", index + 1);
        button(step.type === "click" ? "Pick again" : "Change", actions, () => editStep(index));
        button("Test", actions, async () => { const at = { ...draft, name: draft.name || "Test", ...scope.read() }; const result = await run(at, [step]); if (result.error) say(result.error, true); else if (result.ok) say(`Step ${index + 1} worked.`); }).title = "Runs this step on the page now";
        button("Remove", actions, () => { draft.steps.splice(index, 1); touch(); drawSteps(); });
        const target = step.locator && (() => engine.probe({ locator: step.locator }).element);
        if (target) { item.addEventListener("mouseenter", () => outline.show(target())); item.addEventListener("mouseleave", () => outline.hide()); }
        if (focus?.[0] === index) { const node = actions.querySelector(`[data-move="${focus[1]}"]`); (node.disabled ? actions.querySelector("[data-move]:not(:disabled)") : node)?.focus(); }
      });
    }
    button("+ Fill a field", add, () => fillStep()); button("+ Click something", add, () => clickStep());
    button("+ Wait", add, () => waitStep()); button("+ Built-in autofill", add, () => builtInStep());

    el("h3", "Where to start it", main);
    const inPanel = check("Show in the FEP tools panel", main, draft.inPanel); inPanel.addEventListener("change", touch);
    const onPage = check("Add a button to the page", main, !!draft.button);
    const buttonBox = el("div", undefined, main);
    const drawButton = () => {
      buttonBox.replaceChildren(); buttonBox.hidden = !onPage.checked; if (!onPage.checked) return;
      el("p", draft.button ? `Placed next to “${draft.button.anchor.value}”.` : "Choose where the button should go.", buttonBox);
      const row = el("div", undefined, buttonBox); row.className = "actions"; row.style.marginTop = "4px";
      button(draft.button ? "Choose another place" : "Choose the place", row, async () => { const element = await pick("anchor"); if (!element) return; draft.button = { anchor: engine.describeTarget(element, "anchor"), position: draft.button?.position || "after" }; touch(); drawButton(); });
      if (draft.button) { const side = choice("Position", buttonBox, [["after", "After it"], ["before", "Before it"]], draft.button.position); side.addEventListener("change", () => { draft.button.position = side.value; touch(); }); }
    };
    onPage.addEventListener("change", () => { touch(); drawButton(); }); drawButton();
    const scopeBox = el("div", undefined, main); scope.read = scopeEditor(scopeBox, draft); scopeBox.addEventListener("input", touch);
    const actions = el("div", undefined, main); actions.className = "actions"; actions.style.marginTop = "20px";
    button("Save flow", actions, async () => {
      if (editorBox.childElementCount) throw new Error("Keep or cancel the step you are editing first.");
      if (!name.value.trim()) { name.focus(); throw new Error("Give the flow a name."); }
      if (!draft.steps.length) throw new Error("Add at least one step.");
      if (onPage.checked && !draft.button) throw new Error("Choose where the page button should go, or untick it.");
      if (!inPanel.checked && !onPage.checked) throw new Error("Choose at least one place to start the flow from.");
      const flow = cleanFlow({ ...draft, name: name.value, inPanel: inPanel.checked, button: onPage.checked ? draft.button : null, ...scope.read() }, draft.id);
      if (!flow) throw new Error("One of the steps is incomplete. Change it, then save again.");
      await saveFlow(flow); drawer.dirty = false; await show("flows"); say(`Saved “${flow.name}”.`);
    }, false);
    button("Back to flows", actions, () => leave(() => show("flows")));
    drawSteps(); name.focus();
  }

  // ── Requests tab: the saved cURL templates keep their own editor and review screen ──
  async function showRequests() {
    const tools = globalThis.FepRequestTools, items = await tools.templates();
    if (!drawer) return;
    const main = drawer.main; main.replaceChildren();
    el("p", "These are the requests behind the survey, installation, QC, and advance payment buttons. Change their values, or paste a cURL to replace one. Opening one here sends nothing until you review it.", main);
    for (const item of items) {
      const box = el("div", undefined, main); box.className = "row";
      const head = button("", box, () => { closeDrawer(true); return tools.edit(item.key); }); head.className = "row-head"; head.setAttribute("aria-label", item.title);
      const copy = el("span", undefined, head); el("strong", item.title, copy); el("small", item.description, copy);
      const state = el("small", item.saved ? "Your version" : "Default", head); if (item.saved) state.className = "set";
      const mark = el("i", "›", head); mark.style.fontStyle = "normal"; mark.setAttribute("aria-hidden", "true");
    }
    el("p", "Requests are not included in Share, because they can contain access keys.", main);
  }

  // ── Share tab ──
  function parseImport(source) {
    if (source.length > LIMITS.bytes) throw new Error("This file is too large.");
    let data; try { data = JSON.parse(source); } catch (_) { throw new Error("This is not a valid customization file."); }
    if (data?.format !== FORMAT || data.version !== 1) throw new Error("This is not a customization file from this extension.");
    const rules = Array.isArray(data.rules) ? data.rules : [], incoming = Array.isArray(data.flows) ? data.flows : [];
    if (rules.length > LIMITS.rules || incoming.length > LIMITS.flows) throw new Error("This file has too many items.");
    const goodRules = rules.map(cleanRule).filter(Boolean), goodFlows = incoming.map(flow => cleanFlow(flow)).filter(Boolean);
    return { rules: goodRules.map(rule => ({ ...rule, enabled: false })), flows: goodFlows.map(flow => ({ ...flow, enabled: false })), rejected: rules.length + incoming.length - goodRules.length - goodFlows.length };
  }
  async function showShare() {
    const main = drawer.main; main.replaceChildren();
    el("h3", "Export", main);
    el("p", "Creates a file with your saved fields and flows. It includes the values you saved, so remove anything private before you share it.", main);
    const out = el("div", undefined, main); out.className = "actions";
    button("Download my setup", out, async () => {
      const rules = (await engine.rules()).map(({ id, ...rule }) => rule), list = (await loadFlows()).map(({ id, ...flow }) => flow);
      if (!rules.length && !list.length) throw new Error("There is nothing to export yet.");
      const url = URL.createObjectURL(new Blob([JSON.stringify({ format: FORMAT, version: 1, rules, flows: list }, null, 2)], { type: "application/json" }));
      const link = el("a", undefined, drawer.root); link.href = url; link.download = "fep-customizations.json"; link.click(); link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      say(`Exported ${rules.length} saved field${rules.length === 1 ? "" : "s"} and ${list.length} flow${list.length === 1 ? "" : "s"}.`);
    }, false);
    el("h3", "Import", main);
    el("p", "Only import files from people you trust. Everything arrives turned off, and nothing you already have is replaced.", main);
    const file = field("Customization file", main); file.type = "file"; file.accept = ".json,application/json";
    const preview = el("div", undefined, main);
    file.addEventListener("change", async () => {
      preview.replaceChildren(); say("");
      try {
        if (!file.files[0]) return;
        if (file.files[0].size > LIMITS.bytes) throw new Error("This file is too large.");
        const items = parseImport(await file.files[0].text());
        if (!items.rules.length && !items.flows.length) throw new Error("Nothing in this file can be used.");
        const note = el("div", undefined, preview); note.className = "note"; note.style.marginTop = "12px";
        el("strong", `${items.rules.length} saved field${items.rules.length === 1 ? "" : "s"} and ${items.flows.length} flow${items.flows.length === 1 ? "" : "s"}`, note);
        if (items.rejected) el("p", `${items.rejected} item${items.rejected === 1 ? " is" : "s are"} damaged or unsupported and will be left out.`, note).className = "bad";
        for (const rule of items.rules) el("p", `${rule.name}: ${engine.describeValue(rule)}`, note);
        for (const flow of items.flows) { el("p", `Flow “${flow.name}”`, note); const list = el("ol", undefined, note); for (const step of flow.steps) el("li", describeStep(step), list); }
        const actions = el("div", undefined, preview); actions.className = "actions";
        button("Add these, turned off", actions, async () => {
          await engine.updateRules(current => [...current, ...items.rules]);
          if (items.flows.length) await updateFlows(current => [...current, ...items.flows]);
          await show(items.flows.length ? "flows" : "fields"); say("Imported. Turn on the ones you want: flows here, fields under Fields → All saved fields.");
        }, false);
      } catch (error) { say(engine.friendlyError(error), true); }
    });
  }

  function configure(options) { config = { ...config, ...options }; }
  globalThis.FepBuilder = Object.freeze({ open: tab => open(tab).catch(error => say(engine.friendlyError(error), true)), close: () => closeDrawer(true), run, flowsForPage, place, configure, core: Object.freeze({ parseImport, cleanFlow, cleanRule }) });
  loadFlows().then(place).catch(error => console.warn("[FEP MASTER]", "Flows could not be loaded", error));
  // Keep other open tabs in step.
  chrome.storage.onChanged?.addListener((changes, area) => { if (area === "local" && changes[FLOWS_KEY]) { flows = readFlows(changes[FLOWS_KEY].newValue); place(); } });
})();
