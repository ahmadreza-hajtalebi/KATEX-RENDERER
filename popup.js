/* popup.js */
(function(){
  function t(id){ try { return chrome.i18n.getMessage(id) || id; } catch(e){ return id; } }
  document.querySelectorAll("[data-i18n]").forEach(el => { const k = el.getAttribute("data-i18n"); el.textContent = t(k); });

  const toggle = document.getElementById("toggle");
  const status = document.getElementById("status");
  const domainEl = document.getElementById("domain");
  const rescanBtn = document.getElementById("rescan");
  const openConsoleBtn = document.getElementById("openConsole");
  const hint = document.getElementById("hint");
  hint.textContent = t("savedForDomain");

  function statusText(on){ return on ? t("status_on") : t("status_off"); }

  function getActiveTab(){ return new Promise(res => chrome.tabs.query({ active:true, currentWindow:true }, tabs => res(tabs?.[0]||null))); }
  function originFromUrl(url){ try { return (new URL(url)).origin; } catch(e) { return null; } }

  function storageGet(keys){ return new Promise(r => chrome.storage.local.get(keys, v => r(v||{}))); }
  function storageSet(obj){ return new Promise(r => chrome.storage.local.set(obj, () => r())); }

  async function init(){
    const tab = await getActiveTab();
    const origin = tab ? originFromUrl(tab.url) : null;
    domainEl.textContent = origin || "(internal)";

    const k = "latex_enabled::" + (origin || "__null_origin__");
    const res = await storageGet([k, "latex_enabled::__global__", "defaultEnabled"]);
    let enabled;
    if (res && typeof res[k] !== "undefined") enabled = !!res[k];
    else if (res && typeof res["latex_enabled::__global__"] !== "undefined") enabled = !!res["latex_enabled::__global__"];
    else enabled = !!res["defaultEnabled"];

    toggle.checked = enabled;
    status.textContent = statusText(enabled);

    // listen to storage changes and update UI
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== "local") return;
      if (Object.keys(changes).some(key => key.startsWith("latex_enabled::"))) {
        storageGet([k, "latex_enabled::__global__"]).then(r => {
          let e;
          if (typeof r[k] !== "undefined") e = !!r[k];
          else if (typeof r["latex_enabled::__global__"] !== "undefined") e = !!r["latex_enabled::__global__"];
          else e = false;
          toggle.checked = e; status.textContent = statusText(e);
        });
      }
    });

    // toggle handler
    toggle.addEventListener("change", async () => {
      const want = toggle.checked;
      toggle.disabled = true;
      status.textContent = statusText(want);
      const obj = {}; obj[k] = !!want; await storageSet(obj);
      // try notify page directly (non-critical)
      try {
        const tab2 = await getActiveTab();
        if (tab2?.id) chrome.tabs.sendMessage(tab2.id, { type: "LATEX_SET_ENABLED", enabled: want }, () => {});
      } catch(e){}
      toggle.disabled = false;
    });

    // rescan
    rescanBtn.addEventListener("click", async () => {
      try {
        const tab2 = await getActiveTab();
        if (tab2?.id) chrome.tabs.sendMessage(tab2.id, { type: "LATEX_RESCAN" }, () => {});
      } catch(e){}
    });

    openConsoleBtn.addEventListener("click", async () => {
      try {
        const tab2 = await getActiveTab();
        if (tab2?.id) chrome.tabs.sendMessage(tab2.id, { type: "LATEX_LOG_TEST" }, () => {});
      } catch(e){}
    });
  }

  init();
})();
