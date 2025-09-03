/* content.js — robust LaTeX renderer using KaTeX
   - supports $...$, $$...$$, \(...\), \[...\]
   - safe: avoids code/pre/textarea/script/style
   - storage.local driven toggle per-origin (key: latex_enabled::origin)
   - observes dynamic changes (MutationObserver) and shadow roots
*/
(() => {
  const DEBUG = true; // برای دیباگ محلی true کن
  const FORBIDDEN = new Set(["CODE","PRE","TEXTAREA","SCRIPT","STYLE","NOSCRIPT","KBD","SAMP"]);
  const ATTR_PROCESSED = "data-latex-processed-v4";
  const storage = (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) ? chrome.storage.local :
                  (typeof browser !== "undefined" && browser.storage && browser.storage.local) ? browser.storage.local : null;
  const runtime = (typeof chrome !== "undefined" && chrome.runtime) ? chrome.runtime :
                  (typeof browser !== "undefined" && browser.runtime) ? browser.runtime : null;

  function log(...args){ if (DEBUG) console.log("[latex-ext]", ...args); }

  function myOrigin(){ try { return location.origin || "__null_origin__"; } catch(e){ return "__null_origin__"; } }
  function originKey(origin) { return "latex_enabled::" + (origin || myOrigin()); }

  // escaped check
  function isEscaped(text, pos){
    let k = pos - 1, c = 0;
    while (k >= 0 && text[k] === "\\") { c++; k--; }
    return (c % 2) === 1;
  }

  // parse into segments
  function parseSegments(text){
    const segs = [];
    let i = 0, last = 0, L = text.length;
    const pushText = end => { if (end > last) segs.push({type:"text", content: text.slice(last, end)}); };

    while (i < L) {
      // $$ ... $$
      if (text.startsWith("$$", i) && !isEscaped(text, i)) {
        let j = i + 2, found = -1;
        while (j < L) { const idx = text.indexOf("$$", j); if (idx === -1) break; if (!isEscaped(text, idx)) { found = idx; break; } j = idx + 2; }
        if (found !== -1) { pushText(i); segs.push({type:"math", raw:text.slice(i, found+2), content: text.slice(i+2, found), display:true}); i = found + 2; last = i; continue; }
        i += 2; continue;
      }
      // \[ ... \]
      if (text.startsWith("\\[", i) && !isEscaped(text, i)) {
        let j = i + 2, found = -1;
        while (j < L) { const idx = text.indexOf("\\]", j); if (idx === -1) break; if (!isEscaped(text, idx)) { found = idx; break; } j = idx + 2; }
        if (found !== -1) { pushText(i); segs.push({type:"math", raw:text.slice(i, found+2), content: text.slice(i+2, found), display:true}); i = found + 2; last = i; continue; }
        i += 2; continue;
      }
      // \( ... \)
      if (text.startsWith("\\(", i) && !isEscaped(text, i)) {
        let j = i + 2, found = -1;
        while (j < L) { const idx = text.indexOf("\\)", j); if (idx === -1) break; if (!isEscaped(text, idx)) { found = idx; break; } j = idx + 2; }
        if (found !== -1) { pushText(i); segs.push({type:"math", raw:text.slice(i, found+2), content: text.slice(i+2, found), display:false}); i = found + 2; last = i; continue; }
        i += 2; continue;
      }
      // single $ ... $
      if (text[i] === "$" && !isEscaped(text, i)) {
        let j = i + 1, found = -1;
        while (j < L) { const idx = text.indexOf("$", j); if (idx === -1) break; if (!isEscaped(text, idx)) { found = idx; break; } j = idx + 1; }
        if (found !== -1) { pushText(i); segs.push({type:"math", raw:text.slice(i, found+1), content: text.slice(i+1, found), display:false}); i = found + 1; last = i; continue; }
        i += 1; continue;
      }
      i += 1;
    }
    pushText(L);
    return segs;
  }

  function isInForbidden(node){
    for (let n = node; n; n = n.parentNode) {
      if (n.nodeType === 1) {
        if (FORBIDDEN.has(n.nodeName)) return true;
        if (n.classList?.contains("katex") || n.classList?.contains("latex-container")) return true;
      }
    }
    return false;
  }

  function processTextNode(textNode){
    if (!textNode || !textNode.nodeValue) return;
    const text = textNode.nodeValue;
    if (!/[\\$\[]/.test(text)) return;
    const parent = textNode.parentNode;
    if (!parent || isInForbidden(parent)) return;

    let segs;
    try { segs = parseSegments(text); } catch (e) { log("parseSegments error", e); return; }
    if (!segs.some(s => s.type === "math")) return;

    const frag = document.createDocumentFragment();
    for (const s of segs) {
      if (s.type === "text") {
        frag.appendChild(document.createTextNode(s.content));
      } else {
        const container = document.createElement("span");
        container.className = "latex-container";
        container.setAttribute(ATTR_PROCESSED, "1");

        const src = document.createElement("span");
        src.className = "latex-source";
        src.textContent = s.raw;

        const rend = document.createElement("span");
        rend.className = "latex-rendered";
        try {
          if (typeof katex === "undefined" || !katex.renderToString) throw new Error("KaTeX not loaded");
          const html = katex.renderToString(s.content, { displayMode: !!s.display, throwOnError: false, strict: "ignore" });
          rend.innerHTML = html;
        } catch (e) {
          log("katex render error:", e);
          rend.textContent = s.raw;
        }

        if (s.display) container.classList.add("display-block");
        container.appendChild(src);
        container.appendChild(rend);
        frag.appendChild(container);
      }
    }

    try {
      parent.replaceChild(frag, textNode);
    } catch (e) {
      log("replaceChild failed", e);
    }
  }

  // walker & observe
  let observers = new WeakMap();
  function walk(root){
    if(!root) return;
    const tree = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode: function(node) {
        if (isInForbidden(node.parentNode)) return NodeFilter.FILTER_REJECT;
        const v = node.nodeValue || "";
        if (v.trim() === "") return NodeFilter.FILTER_REJECT;
        if (!/[\\$\[]/.test(v)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    }, false);

    const toProc = [];
    while (tree.nextNode()) toProc.push(tree.currentNode);
    for (const n of toProc) processTextNode(n);

    // shadow roots
    const els = root.querySelectorAll ? root.querySelectorAll("*") : [];
    for (const el of els) if (el.shadowRoot) observeRoot(el.shadowRoot);
  }

  function observeRoot(root){
    if (!root || observers.has(root)) return;
    try { walk(root); } catch(e){ log("walk error", e); }
    const mo = new MutationObserver(muts => {
      for (const m of muts) {
        if (m.type === "childList") {
          m.addedNodes.forEach(n => {
            if (n.nodeType === 3) processTextNode(n);
            else if (n.nodeType === 1) { if (n.shadowRoot) observeRoot(n.shadowRoot); try { walk(n); } catch(e){} }
          });
        } else if (m.type === "characterData") {
          processTextNode(m.target);
        }
      }
    });
    try { mo.observe(root, { childList: true, subtree: true, characterData: true }); observers.set(root, mo); log("observer attached"); }
    catch (e) { log("observer attach failed", e); }
  }

  function disconnectAll() {
    for (const [r, mo] of observers) {
      try { mo.disconnect(); } catch {}
    }
    observers = new WeakMap();
  }

  // enabled apply (reads/writes storage via popup)
  let enabled = false;
  function applyEnabled(flag, persist=false){
    enabled = !!flag;
    document.documentElement.classList.toggle("latex-enabled", enabled);
    if (enabled) {
      observeRoot(document);
      const all = document.querySelectorAll("*");
      for (const el of all) if (el.shadowRoot) observeRoot(el.shadowRoot);
    } else {
      disconnectAll();
    }
    if (persist && storage) {
      const k = originKey();
      const obj = {}; obj[k] = enabled;
      try { storage.set(obj); } catch(e){ log("storage.set fail", e); }
    }
  }

  // storage change listener
  if (storage && storage.onChanged) {
    try {
      storage.onChanged.addListener((changes, area) => {
        if (area !== "local") return;
        const k = originKey();
        if (Object.prototype.hasOwnProperty.call(changes, k)) {
          const val = !!changes[k].newValue;
          log("storage change for origin", val);
          applyEnabled(val, false);
          return;
        }
        // fallback global key
        const gk = "latex_enabled::__global__";
        if (Object.prototype.hasOwnProperty.call(changes, gk)) {
          const val = !!changes[gk].newValue;
          log("storage change global", val);
          storage.get(k, res => {
            const specific = res ? res[k] : undefined;
            if (specific === undefined) applyEnabled(val, false);
          });
        }
      });
    } catch(e) { log("storage.onChanged attach failed", e); }
  }

  // runtime messages
  if (runtime && runtime.onMessage) {
    runtime.onMessage.addListener((msg, _sender, sendResponse) => {
      if (!msg) return;
      if (msg.type === "LATEX_GET_ENABLED") {
        sendResponse && sendResponse({ ok:true, enabled: document.documentElement.classList.contains("latex-enabled") });
        return true;
      }
      if (msg.type === "LATEX_SET_ENABLED") {
        applyEnabled(!!msg.enabled, true);
        sendResponse && sendResponse({ ok:true, enabled: document.documentElement.classList.contains("latex-enabled") });
        return true;
      }
      if (msg.type === "LATEX_RESCAN") {
        try { walk(document); } catch(e) { log("rescan err", e); }
        sendResponse && sendResponse({ ok:true });
        return true;
      }
      if (msg.type === "LATEX_LOG_TEST") {
        console.log("[latex-ext] ping from popup (content)");
        sendResponse && sendResponse({ ok:true });
        return true;
      }
    });
  }

  // init: read storage.local to apply initial state
  (function init() {
    if (!storage) { applyEnabled(false, false); return; }
    const k = originKey();
    try {
      storage.get([k, "latex_enabled::__global__", "defaultEnabled"], res => {
        const specific = res ? res[k] : undefined;
        if (specific !== undefined) applyEnabled(!!specific, false);
        else if (res && res["latex_enabled::__global__"] !== undefined) applyEnabled(!!res["latex_enabled::__global__"], false);
        else if (res && res["defaultEnabled"] !== undefined) applyEnabled(!!res["defaultEnabled"], false);
        else applyEnabled(false, false);
      });
    } catch (e) { log("storage.get error", e); applyEnabled(false, false); }
    try { window.__latex_ext_rescan = () => walk(document); } catch(e) {}
  })();
})();
