// Guesses handwritten pages from a question paper. Photos and PDFs are read in the browser.
const SIZES = { short: ["Short", .25], medium: ["Medium", 1], long: ["Long", 2] };
const NUMBER = /^\s*(?:(?:q(?:ue(?:stion)?)?\s*\.?\s*)?\d{1,2}\s*[.):\]](?!\d)|q\s*\.?\s*\d{1,2}\b[.):]?|\([a-z0-9]{1,3}\)|[a-h]\)|[ivx]{1,4}[.)]|[•*–-])\s*/i;
const DIAGRAM = /\b(diagram|draw|sketch|flow ?chart|circuit)\b/i;

const NOT_A_QUESTION = /\b(total|max(imum)?\.?)\s*marks\b/i;
const HEADING = /^(section|part|unit)\b|\bmarks?\s*each\b|\d+\s*[x×*]\s*\d+\s*=\s*\d+/i;

// The marks written against one question, or 0 if there are none.
function marksOf(q) {
  const m = q.match(/(\d{1,2})\s*marks?\b/i) || q.match(/[[(]\s*(\d{1,2})\s*m?\s*[\])][.\s]*$/i) || q.match(/\s(\d{1,2})\s*M[.\s]*$/);
  return m ? Number(m[1]) : 0;
}

// Marks a heading gives to every question under it: "2 marks each" or "5 x 2 = 10".
function eachMarks(line) {
  const m = line.match(/(\d{1,2})\s*marks?\s*each/i) || line.match(/\d+\s*[x×*]\s*(\d{1,2})\s*=/);
  return m ? Number(m[1]) : 0;
}

// Numbered papers: unnumbered lines continue the question above, and the title is skipped.
// Otherwise every line is one question. Headings are never questions.
function splitQuestions(text) {
  const lines = text.split("\n").map(l => l.trim()).filter(l => /[a-z]{2}|\d\s*[x×*]\s*\d/i.test(l) && !NOT_A_QUESTION.test(l));
  const numbered = lines.some(l => NUMBER.test(l));
  const out = [];
  let each = 0, open = false;
  for (const line of lines) {
    const bare = line.replace(NUMBER, "");
    if (HEADING.test(bare)) { each = eachMarks(bare); open = false; }
    else if (!numbered || NUMBER.test(line)) { out.push({ q: bare, each }); open = true; }
    else if (open) out[out.length - 1].q += " " + line;
  }
  return out.filter(o => /[a-z]{2}/i.test(o.q))
    .map(o => o.each && !marksOf(o.q) ? `${o.q} (${o.each} marks)` : o.q);
}

// Marks decide when the paper gives them (1-2 short, 3-5 medium, 6 up long). Otherwise the wording does.
function sizeOf(q) {
  const marks = marksOf(q);
  if (marks) return marks <= 2 ? "short" : marks <= 5 ? "medium" : "long";
  if (/\b(in detail|detailed|derive|discuss|elaborate|prove|design|write a program)\b/i.test(q) || DIAGRAM.test(q)) return "long";
  if (/^(define|state|name|list|mention|expand|what (is|are)|give (one|two|the full)|full form)\b/i.test(q)) return "short";
  return "medium";
}

function totalPages(items) {
  const pages = Math.ceil(items.reduce((sum, i) => sum + SIZES[i.size][1], 0));
  const diagram = Math.min(pages, items.filter(i => DIAGRAM.test(i.q)).length);
  return { pages, diagram, normal: pages - diagram };
}

// The function wrapper keeps these names from replacing the page's own, such as show() in app.js.
if (typeof document !== "undefined" && document.getElementById("questions")) (() => {
  const $ = id => document.getElementById(id);
  const say = t => { $("paper-status").textContent = t; };
  let items = [];

  function show() {
    const { pages, diagram, normal } = totalPages(items);
    say(items.length ? `${items.length} questions, about ${pages} pages (${diagram} with diagrams). Change any length that looks wrong. It's a guess, so agree the final count with your writer.` : "No questions found yet.");
    if (!items.length) return;
    $("normal").value = normal;
    $("diagram").value = diagram;
    update();
  }

  function list() {
    items = splitQuestions($("questions").value).map(q => ({ q, size: sizeOf(q) }));
    $("sizes").replaceChildren(...items.map(item => {
      const row = document.createElement("li"), text = document.createElement("span"), pick = document.createElement("select");
      text.textContent = item.q;
      pick.setAttribute("aria-label", "Answer length for: " + item.q);
      for (const [value, [label]] of Object.entries(SIZES)) pick.append(new Option(label, value, false, value === item.size));
      pick.onchange = () => { item.size = pick.value; show(); };
      row.append(text, pick);
      return row;
    }));
    show();
  }

  const loadScript = src => new Promise((ok, fail) => {
    const s = document.createElement("script");
    Object.assign(s, { src, onload: ok, onerror: () => { s.remove(); fail(new Error("offline")); } });
    document.head.append(s);
  });

  async function ocr(images) {
    if (!window.Tesseract) await loadScript("https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js");
    const worker = await Tesseract.createWorker("eng", 1, { errorHandler: () => {} }); // failures still reject below
    try {
      let text = "";
      for (const image of images) text += (await worker.recognize(image)).data.text + "\n";
      return text;
    } finally { await worker.terminate(); }
  }

  // A typed PDF already holds its text. A scanned one is drawn and read like a photo.
  async function readPdf(file) {
    const base = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4/build/";
    const pdfjs = await import(base + "pdf.min.mjs");
    pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    const pages = [];
    for (let n = 1; n <= Math.min(doc.numPages, 5); n++) pages.push(await doc.getPage(n));
    let text = "";
    for (const page of pages) text += (await page.getTextContent()).items.map(i => i.str + (i.hasEOL ? "\n" : "")).join("") + "\n";
    if (text.trim().length > 20) return text;
    const images = [];
    for (const page of pages) {
      const viewport = page.getViewport({ scale: 2 }), canvas = document.createElement("canvas");
      Object.assign(canvas, { width: viewport.width, height: viewport.height });
      await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
      images.push(canvas);
    }
    return ocr(images);
  }

  $("paper").addEventListener("change", async () => {
    const file = $("paper").files[0];
    if (!file) return;
    $("paper").disabled = true;
    say("Reading your paper. The first time can take a minute.");
    try {
      $("questions").value = (file.type === "application/pdf" ? await readPdf(file) : await ocr([file])).replace(/\n\s*\n/g, "\n").trim();
      list();
    } catch {
      say("Couldn't read that file. Try a clearer photo, or type the questions below.");
    }
    $("paper").disabled = false;
    $("paper").value = "";
  });
  $("questions").addEventListener("input", list);
})();
