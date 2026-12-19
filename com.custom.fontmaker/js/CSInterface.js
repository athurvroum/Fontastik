/**
 * Minimal Adobe CEP CSInterface wrapper compatible with CEP 9 - 13+
 */
var SystemPath = {
  USER_DATA: "userData",
  COMMON_FILES: "commonFiles",
  MY_DOCUMENTS: "myDocuments",
  APPLICATION: "application",
  EXTENSION: "extension",
  HOST_APPLICATION: "hostApplication"
};

function CSInterface() {}

CSInterface.prototype.isInsideCEP = function () {
  return typeof window !== "undefined" && (typeof window.__adobe_cep__ !== "undefined" || typeof window.cep !== "undefined");
};

CSInterface.prototype.evalScript = function (script, callback) {
  if (typeof window === "undefined" || typeof window.__adobe_cep__ === "undefined") {
    if (callback) callback('{"ok":false,"error":"Hors environnement Adobe Illustrator (CEP)."}');
    return;
  }
  if (callback === null || callback === undefined) {
    callback = function () {};
  }
  window.__adobe_cep__.evalScript(script, callback);
};

CSInterface.prototype.getSystemPath = function (pathType) {
  if (typeof window === "undefined" || typeof window.__adobe_cep__ === "undefined") return "";
  var path = decodeURI(window.__adobe_cep__.getSystemPath(pathType));
  var OSVersion = this.getOSInformation();
  if (OSVersion.indexOf("Windows") >= 0) {
    path = path.replace("file:///", "");
  } else if (OSVersion.indexOf("Mac") >= 0) {
    path = path.replace("file://", "");
  }
  return path;
};

CSInterface.prototype.getHostEnvironment = function () {
  if (typeof window === "undefined" || typeof window.__adobe_cep__ === "undefined") return null;
  try {
    return JSON.parse(window.__adobe_cep__.getHostEnvironment());
  } catch (e) {
    return null;
  }
};

CSInterface.prototype.getOSInformation = function () {
  var userAgent = navigator.userAgent;
  if (navigator.platform === "Win32" || navigator.platform === "Windows" || userAgent.indexOf("Windows") >= 0) {
    return "Windows";
  }
  if (navigator.platform.indexOf("Mac") >= 0 || userAgent.indexOf("Macintosh") >= 0) {
    return "Mac OS";
  }
  return navigator.platform || "Unknown";
};
