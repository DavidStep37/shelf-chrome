const names = new Set([
  "search",
  "sun",
  "moon",
  "settings-2",
  "check",
  "undo-2",
  "arrow-up-right",
  "languages",
  "bookmark",
]);
export function icon(name) {
  if (!names.has(name)) throw Error("Unknown icon");
  const image = document.createElement("img");
  image.className = "icon";
  image.src = `icons/${name}.svg`;
  image.alt = "";
  image.setAttribute("aria-hidden", "true");
  return image;
}
