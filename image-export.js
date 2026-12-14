// 이미지로 저장 (PDF pages → PNG/JPG), rendered with pdf.js entirely in the browser.
import * as pdfjsLib from "./vendor/pdfjs/pdf.min.mjs";

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL("./vendor/pdfjs/pdf.worker.min.mjs", import.meta.url).href;

const T = window.PdfTools;
const $ = (id) => document.getElementById(id);

const drop = $("imgDrop");
const input = $("imgInput");
const pick = $("imgPick");
const src = $("imgSrc");
const nameEl = $("imgName");
const metaEl = $("imgMeta");
const removeBtn = $("imgRemove");
const opts = $("imgOpts");
const pagesInput = $("imgPages");
const selAll = $("imgSelAll");
const selNone = $("imgSelNone");
const grid = $("imgGrid");
const dpiSel = $("imgDpi");
const preview = $("imgPreview");
const btn = $("imgBtn");
const statusEl = $("imgStatus");

// Upper bounds so a huge page at 300dpi can't exhaust the browser's memory.
const MAX_SIDE = 8000;
const MAX_PIXELS = 36e6;

let doc = null;          // pdf.js PDFDocumentProxy
let file = null;         // { name, size, pages }
let selected = new Set(); // 1-based page numbers
let generation = 0;      // bumps on every file change, cancels stale thumbnail work

function setStatus(text, kind) {
  statusEl.textContent = text || "";
  statusEl.className = "status" + (kind ? " " + kind : "");
}

function format() {
  return document.querySelector('input[name="imgFormat"]:checked').value; // "png" | "jpg"
}

// [1,2,3,5,7,8] → "1-3, 5, 7-8"
function compact(nums) {
  const out = [];
  for (let i = 0; i < nums.length; i++) {
    let j = i;
    while (j + 1 < nums.length && nums[j + 1] === nums[j] + 1) j++;
    out.push(i === j ? String(nums[i]) : nums[i] + "-" + nums[j]);
    i = j;
  }
  return out.join(", ");
}

function sortedSelection() {
  return Array.from(selected).sort((a, b) => a - b);
}

function syncGrid() {
  grid.querySelectorAll(".pg").forEach((el) => {
    const on = selected.has(Number(el.dataset.page));
    el.classList.toggle("on", on);
    el.setAttribute("aria-pressed", String(on));
  });
}

function render() {
  const has = !!file;
  src.hidden = !has;
  opts.hidden = !has;
  preview.hidden = !has;
  drop.classList.toggle("compact", has);
  drop.querySelector(".dropzone-title").textContent =
    has ? "다른 PDF로 바꾸기" : "이미지로 저장할 PDF를 이곳에 끌어다 놓으세요";

  if (!has) { btn.disabled = true; btn.textContent = "이미지로 저장"; return; }

  nameEl.textContent = file.name;
  nameEl.title = file.name;
  metaEl.textContent = file.pages + "쪽 · " + T.fmtSize(file.size);
  syncGrid();

  const n = selected.size;
  const fmt = format().toUpperCase();
  if (n === 0) {
    preview.className = "preview error";
    preview.textContent = "저장할 쪽을 하나 이상 선택해 주세요.";
    btn.disabled = true;
    btn.textContent = "이미지로 저장";
    return;
  }
  preview.className = "preview";
  preview.innerHTML = "<b>" + n + "쪽</b> 선택 → " + fmt + " 이미지 " + n + "개" +
    (n > 1 ? " (ZIP으로 묶어 저장)" : "") + " · " + T.escapeHtml(compact(sortedSelection())) + "쪽";
  btn.disabled = false;
  btn.textContent = n > 1 ? fmt + " " + n + "장 저장 (ZIP)" : fmt + "로 저장";
}

async function buildThumbnails(gen) {
  grid.innerHTML = "";
  for (let p = 1; p <= file.pages; p++) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "pg";
    b.dataset.page = String(p);
    b.setAttribute("aria-label", p + "쪽 선택");
    b.innerHTML = '<span class="pg-img"></span><span class="pg-num">' + p + "</span>";
    grid.appendChild(b);
  }
  syncGrid();
  for (let p = 1; p <= file.pages; p++) {
    if (gen !== generation) return;
    try {
      const page = await doc.getPage(p);
      const base = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: 220 / Math.max(base.width, base.height) });
      const canvas = document.createElement("canvas");
      canvas.width = Math.ceil(vp.width);
      canvas.height = Math.ceil(vp.height);
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      page.cleanup();
      if (gen !== generation) return;
      const slot = grid.querySelector('.pg[data-page="' + p + '"] .pg-img');
      if (slot) slot.appendChild(canvas);
    } catch (e) { /* a page that fails to preview can still be exported */ }
  }
}

async function load(f) {
  if (!f || !T.isPdfFile(f)) { setStatus("PDF 파일만 선택할 수 있어요.", "error"); return; }
  setStatus("여는 중…");
  const gen = ++generation;
  if (doc) { doc.destroy(); doc = null; }
  file = null;
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const d = await pdfjsLib.getDocument({
      data: bytes,
      isEvalSupported: false,
      enableXfa: false,
      cMapUrl: new URL("./vendor/pdfjs/cmaps/", import.meta.url).href,
      cMapPacked: true,
      standardFontDataUrl: new URL("./vendor/pdfjs/standard_fonts/", import.meta.url).href
    }).promise;
    if (gen !== generation) { d.destroy(); return; }
    doc = d;
    file = { name: f.name, size: f.size, pages: d.numPages };
    selected = new Set();
    for (let p = 1; p <= d.numPages; p++) selected.add(p);
    pagesInput.value = "";
    setStatus("");
    render();
    buildThumbnails(gen);
  } catch (err) {
    setStatus(err && err.name === "PasswordException"
      ? "암호로 보호된 파일이라 열 수 없어요."
      : "PDF를 읽을 수 없는 파일이에요.", "error");
    render();
  }
}

function clear() {
  generation++;
  if (doc) { doc.destroy(); doc = null; }
  file = null;
  selected = new Set();
  grid.innerHTML = "";
  pagesInput.value = "";
  setStatus("");
  render();
}

async function renderPage(n, scale, fmt) {
  const page = await doc.getPage(n);
  let vp = page.getViewport({ scale });
  const shrink = Math.min(1, MAX_SIDE / Math.max(vp.width, vp.height), Math.sqrt(MAX_PIXELS / (vp.width * vp.height)));
  if (shrink < 1) vp = page.getViewport({ scale: scale * shrink });
  const canvas = document.createElement("canvas");
  canvas.width = Math.floor(vp.width);
  canvas.height = Math.floor(vp.height);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  page.cleanup();
  const mime = fmt === "png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((res) => canvas.toBlob(res, mime, fmt === "jpg" ? 0.92 : undefined));
  canvas.width = canvas.height = 0; // free the backing store right away
  if (!blob) throw new Error(n + "쪽을 이미지로 바꾸지 못했어요.");
  return new Uint8Array(await blob.arrayBuffer());
}

// --- events ---
pick.addEventListener("click", (e) => { e.stopPropagation(); input.click(); });
drop.addEventListener("click", () => input.click());
drop.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); input.click(); }
});
input.addEventListener("change", () => { if (input.files[0]) load(input.files[0]); input.value = ""; });
["dragenter", "dragover"].forEach((evt) =>
  drop.addEventListener(evt, (e) => { e.preventDefault(); drop.classList.add("drag-over"); }));
["dragleave", "drop"].forEach((evt) =>
  drop.addEventListener(evt, (e) => { e.preventDefault(); drop.classList.remove("drag-over"); }));
drop.addEventListener("drop", (e) => {
  const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) load(f);
});
removeBtn.addEventListener("click", clear);

grid.addEventListener("click", (e) => {
  const el = e.target.closest(".pg");
  if (!el) return;
  const p = Number(el.dataset.page);
  if (selected.has(p)) selected.delete(p); else selected.add(p);
  pagesInput.value = selected.size === file.pages ? "" : compact(sortedSelection());
  setStatus("");
  render();
});

pagesInput.addEventListener("input", () => {
  if (!file) return;
  const text = pagesInput.value.trim();
  setStatus("");
  if (!text) {
    selected = new Set();
    for (let p = 1; p <= file.pages; p++) selected.add(p);
    render();
    return;
  }
  const r = T.parseRanges(text, file.pages);
  if (r.error) {
    preview.hidden = false;
    preview.className = "preview error";
    preview.textContent = r.error;
    btn.disabled = true;
    return;
  }
  selected = new Set();
  r.ranges.forEach((x) => { for (let p = x.from; p <= x.to; p++) selected.add(p); });
  render();
});

selAll.addEventListener("click", () => {
  if (!file) return;
  for (let p = 1; p <= file.pages; p++) selected.add(p);
  pagesInput.value = "";
  render();
});
selNone.addEventListener("click", () => {
  selected = new Set();
  pagesInput.value = "";
  render();
});
opts.addEventListener("change", (e) => { if (e.target.name === "imgFormat") render(); });

btn.addEventListener("click", async () => {
  if (!file || selected.size === 0) return;
  const pages = sortedSelection();
  const fmt = format();
  const scale = Number(dpiSel.value) / 72;
  const base = T.baseName(file.name);
  const pad = Math.max(2, String(file.pages).length);
  const gen = generation;

  btn.disabled = true;
  btn.classList.add("loading");
  try {
    const out = [];
    for (let i = 0; i < pages.length; i++) {
      setStatus("변환 중… (" + (i + 1) + "/" + pages.length + ")");
      const bytes = await renderPage(pages[i], scale, fmt);
      if (gen !== generation) return;
      out.push({ name: base + "_p" + String(pages[i]).padStart(pad, "0") + "." + fmt, bytes });
    }
    if (out.length === 1) {
      await T.saveFile(out[0].bytes, out[0].name);
    } else {
      if (typeof JSZip === "undefined") throw new Error("ZIP 라이브러리를 불러오지 못했어요.");
      const zip = new JSZip();
      out.forEach((f) => zip.file(f.name, f.bytes));
      await T.saveFile(await zip.generateAsync({ type: "uint8array" }), base + "_이미지.zip");
    }
    setStatus(out.length > 1 ? out.length + "장을 ZIP으로 저장했어요." : "저장했어요.", "success");
  } catch (err) {
    setStatus((err && err.message) || "변환 중 문제가 생겼어요. 다시 시도해 주세요.", "error");
  } finally {
    btn.classList.remove("loading");
    render();
  }
});

render();
