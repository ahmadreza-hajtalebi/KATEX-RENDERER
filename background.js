// background.js (MV2 - firefox)
(function(){
  try {
    if (typeof browser !== "undefined" && browser.runtime && browser.runtime.onInstalled) {
      browser.runtime.onInstalled.addListener(() => console.log("LaTeX Beautifier installed (firefox bg)"));
    } else if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.onInstalled) {
      chrome.runtime.onInstalled.addListener(() => console.log("LaTeX Beautifier installed (chrome-like bg)"));
    }
  } catch(e) {
    console.error("bg init error", e);
  }
})();
