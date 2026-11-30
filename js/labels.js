const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isGuid(value) {
  return GUID.test(String(value || "").trim());
}

export function humanText(value) {
  const text = String(value || "").trim();
  if (!text || isGuid(text) || text === "undefined" || text === "null") return "";
  return text;
}

export function controlLabel(control) {
  const objectName = humanText(control?.objectName);
  const controlName = humanText(control?.controlName || control?.name);
  const display = humanText(control?.displayName);
  const given = humanText(control?.label);
  if (objectName && controlName && controlName !== objectName && !controlName.startsWith(`${objectName} / `)) {
    return `${objectName} / ${controlName}`;
  }
  if (controlName && !controlName.startsWith("unnamed")) return controlName;
  if (objectName) return objectName;
  if (display) return display;
  if (given && !given.startsWith("unnamed") && !given.startsWith("unbenannt")) return given;
  const id = String(control?.id || "");
  const short = id.replace(/-/g, "").slice(0, 8) || "?";
  return `unnamed (${short})`;
}
