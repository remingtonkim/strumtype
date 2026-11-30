const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const columnCount = 56;
const columns = 6;
const cellSize = 180;
const cellGap = 40;
const margin = 60;
const posterWidth = margin * 2 + columns * cellSize + (columns - 1) * cellGap;
const posterHeight = margin * 2 + 5 * cellSize + 4 * cellGap;
const posterPageWidth = 1440;
const posterPageHeight = 1920;
const fftSize = 2048;
const fftHalfSize = fftSize / 2;
const fftWindow = new Float64Array(fftSize);
const fftTwiddleReal = new Float64Array(fftHalfSize);
const fftTwiddleImag = new Float64Array(fftHalfSize);

for (let index = 0; index < fftSize; index += 1) {
  fftWindow[index] = 0.5 - 0.5 * Math.cos((2 * Math.PI * index) / (fftSize - 1));
}
for (let index = 0; index < fftHalfSize; index += 1) {
  const angle = (-2 * Math.PI * index) / fftSize;
  fftTwiddleReal[index] = Math.cos(angle);
  fftTwiddleImag[index] = Math.sin(angle);
}

const canvas = document.querySelector("#letter-canvas");
const uploadInput = document.querySelector("#audio-file");
const uploadButton = document.querySelector("#upload-button");
const dropZone = document.querySelector("#drop-zone");
const uploadError = document.querySelector("#upload-error");
const audioPlayer = document.querySelector("#audio-player");
const artworkMetadata = document.querySelector("#artwork-metadata");
const fontSelect = document.querySelector("#font-select");
const boldToggle = document.querySelector("#bold-toggle");
const italicToggle = document.querySelector("#italic-toggle");
const fontColor = document.querySelector("#font-color");
const exportButton = document.querySelector("#export-pdf");
const homePage = document.querySelector("#home-page");
const aboutPage = document.querySelector("#about-page");

let waveformSegments = Array.from({ length: alphabet.length }, () => Array(columnCount).fill(0));
let spectralBrightnessSegments = Array(alphabet.length).fill(0);
let hasAudio = false;
let audioUrl = null;
let currentAudioName = "";
let isBold = false;
let isItalic = false;

function fontDeclaration(size, fontFamily = fontSelect.value) {
  const style = isItalic ? "italic " : "";
  const weight = isBold ? "700" : "500";
  return `${style}${weight} ${size}px ${fontFamily}`;
}

function fontDisplayName() {
  const styles = [isBold && "Bold", isItalic && "Italic"].filter(Boolean);
  return [fontSelect.options[fontSelect.selectedIndex].text, ...styles].join(" ");
}

function drawPoster(target = canvas, scale = 1, includeMetadata = false) {
  const ctx = target.getContext("2d");
  const width = includeMetadata ? posterPageWidth : posterWidth;
  const height = includeMetadata ? posterPageHeight : posterHeight;
  target.width = Math.round(width * scale);
  target.height = Math.round(height * scale);
  ctx.scale(scale, scale);
  ctx.fillStyle = "#faf9f6";
  ctx.fillRect(0, 0, width, height);

  const fontFamily = fontSelect.value;
  const xOffset = includeMetadata ? (posterPageWidth - posterWidth) / 2 : 0;
  const yOffset = includeMetadata
    ? Math.round((posterPageHeight - 100 - posterHeight) / 2)
    : 0;
  const mask = document.createElement("canvas");
  mask.width = cellSize;
  mask.height = cellSize;
  const maskContext = mask.getContext("2d");

  for (let index = 0; index < alphabet.length; index += 1) {
    const influence = 0.55 + spectralBrightnessSegments[index] * 1.15;
    const row = Math.floor(index / columns);
    const rowStart = row * columns;
    const lettersInRow = Math.min(columns, alphabet.length - rowStart);
    const x = xOffset + margin + (columns - lettersInRow) * (cellSize + cellGap) / 2
      + (index - rowStart) * (cellSize + cellGap);
    const y = yOffset + margin + row * (cellSize + cellGap);

    maskContext.clearRect(0, 0, cellSize, cellSize);
    maskContext.fillStyle = fontColor.value;
    maskContext.textAlign = "center";
    maskContext.textBaseline = "middle";
    maskContext.font = fontDeclaration(137, fontFamily);
    maskContext.fillText(alphabet[index], cellSize / 2, cellSize / 2 + 2, cellSize - 20);

    ctx.save();
    ctx.beginPath();
    ctx.rect(x + 1, y + 1, cellSize - 2, cellSize - 2);
    ctx.clip();
    if (!hasAudio) {
      ctx.drawImage(mask, x, y);
    } else {
      for (let column = 0; column < columnCount; column += 1) {
        const signal = waveformSegments[index][column];
        const amplitude = Math.abs(signal);
        const verticalScale = 1 + amplitude * 0.42 * influence;
        const offset = signal * 20 * influence;
        const sourceX = column * cellSize / columnCount;
        const sourceWidth = cellSize / columnCount + 0.8;
        const destinationY = y + (cellSize - cellSize * verticalScale) / 2 + offset;
        ctx.drawImage(
          mask,
          sourceX, 0, sourceWidth, cellSize,
          x + sourceX, destinationY, sourceWidth, cellSize * verticalScale,
        );
      }
    }
    ctx.restore();

  }

  if (includeMetadata) drawPosterMetadata(ctx, fontFamily);
}

function wrapText(ctx, text, maxWidth) {
  const lines = [];
  let line = "";

  for (const word of text.split(/\s+/)) {
    const candidate = line ? `${line} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
      continue;
    }

    if (line) lines.push(line);
    line = "";
    let part = "";
    for (const character of Array.from(word)) {
      if (part && ctx.measureText(part + character).width > maxWidth) {
        lines.push(part);
        part = character;
      } else {
        part += character;
      }
    }
    line = part;
  }

  if (line) lines.push(line);
  return lines;
}

function drawPosterMetadata(ctx, fontFamily) {
  ctx.fillStyle = fontColor.value;
  ctx.font = fontDeclaration(15, fontFamily);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  const lines = [
    ...wrapText(ctx, `${currentAudioName || "No audio selected"} / ${fontDisplayName()}`, posterPageWidth - margin * 2),
  ];
  const lineHeight = 20;
  const firstBaseline = posterPageHeight - margin - (lines.length - 1) * lineHeight;
  lines.forEach((line, index) => ctx.fillText(line, margin, firstBaseline + index * lineHeight));
}

function updateArtwork() {
  const filename = currentAudioName.replace(/\.mp3$/i, "") || "No audio selected";
  artworkMetadata.style.color = fontColor.value;
  artworkMetadata.textContent = `${filename} / ${fontDisplayName()}`;
  drawPoster();
}

function setError(message) {
  uploadError.textContent = message;
  uploadError.hidden = !message;
}

function fftInPlace(real, imaginary) {
  const length = real.length;

  for (let index = 1, reversed = 0; index < length; index += 1) {
    let bit = length >> 1;
    while (reversed & bit) {
      reversed ^= bit;
      bit >>= 1;
    }
    reversed ^= bit;
    if (index < reversed) {
      [real[index], real[reversed]] = [real[reversed], real[index]];
      [imaginary[index], imaginary[reversed]] = [imaginary[reversed], imaginary[index]];
    }
  }

  for (let size = 2; size <= length; size *= 2) {
    const halfSize = size / 2;
    const twiddleStride = length / size;
    for (let start = 0; start < length; start += size) {
      for (let offset = 0; offset < halfSize; offset += 1) {
        const twiddleIndex = offset * twiddleStride;
        const evenIndex = start + offset;
        const oddIndex = evenIndex + halfSize;
        const oddReal = real[oddIndex] * fftTwiddleReal[twiddleIndex]
          - imaginary[oddIndex] * fftTwiddleImag[twiddleIndex];
        const oddImaginary = real[oddIndex] * fftTwiddleImag[twiddleIndex]
          + imaginary[oddIndex] * fftTwiddleReal[twiddleIndex];
        const evenReal = real[evenIndex];
        const evenImaginary = imaginary[evenIndex];
        real[evenIndex] = evenReal + oddReal;
        imaginary[evenIndex] = evenImaginary + oddImaginary;
        real[oddIndex] = evenReal - oddReal;
        imaginary[oddIndex] = evenImaginary - oddImaginary;
      }
    }
  }
}

function calculateSpectralBrightness(channelData, sampleRate, sampleCount) {
  const real = new Float64Array(fftSize);
  const imaginary = new Float64Array(fftSize);
  const brightness = [];
  const lowCentroid = 250;
  const highCentroid = 7000;
  const normalization = Math.log(highCentroid / lowCentroid);
  const hopSize = fftSize / 2;

  for (let segment = 0; segment < alphabet.length; segment += 1) {
    const segmentStart = Math.floor(segment * sampleCount / alphabet.length);
    const segmentEnd = Math.floor((segment + 1) * sampleCount / alphabet.length);
    const segmentLength = segmentEnd - segmentStart;
    const availableFrames = segmentLength <= fftSize
      ? 1
      : Math.ceil((segmentLength - fftSize) / hopSize) + 1;
    const frameCount = Math.min(4, availableFrames);
    let centroidSum = 0;
    let measuredFrames = 0;

    for (let frame = 0; frame < frameCount; frame += 1) {
      const frameStart = segmentLength <= fftSize
        ? segmentStart
        : segmentStart + Math.round(
          (segmentLength - fftSize) * frame / Math.max(1, frameCount - 1),
        );
      let weightedMagnitude = 0;
      let totalMagnitude = 0;

      for (const channel of channelData) {
        real.fill(0);
        imaginary.fill(0);
        const samplesInFrame = Math.min(fftSize, segmentEnd - frameStart);
        for (let sample = 0; sample < samplesInFrame; sample += 1) {
          real[sample] = channel[frameStart + sample] * fftWindow[sample];
        }
        fftInPlace(real, imaginary);

        for (let bin = 1; bin <= fftHalfSize; bin += 1) {
          const magnitude = Math.hypot(real[bin], imaginary[bin]);
          weightedMagnitude += magnitude * bin * sampleRate / fftSize;
          totalMagnitude += magnitude;
        }
      }

      if (totalMagnitude > 0) {
        centroidSum += weightedMagnitude / totalMagnitude;
        measuredFrames += 1;
      }
    }

    const centroid = measuredFrames ? centroidSum / measuredFrames : 0;
    const normalized = centroid > 0
      ? (Math.log(centroid / lowCentroid) / normalization)
      : 0;
    brightness.push(Math.max(0, Math.min(1, normalized)));
  }

  return brightness;
}

async function decodeAudio(file) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (!AudioContextClass) {
    throw new Error("This browser does not support audio processing. Try a current version of Chrome, Firefox, or Safari.");
  }

  const audioContext = new AudioContextClass();
  try {
    const decoded = await audioContext.decodeAudioData(await file.arrayBuffer());
    const channelData = Array.from({ length: decoded.numberOfChannels }, (_, i) => decoded.getChannelData(i));
    const raw = [];
    const totalColumns = alphabet.length * columnCount;
    const sampleCount = decoded.length;

    for (let column = 0; column < totalColumns; column += 1) {
      const start = Math.floor(column * sampleCount / totalColumns);
      const end = Math.max(start + 1, Math.floor((column + 1) * sampleCount / totalColumns));
      let peak = 0;
      for (let sample = start; sample < Math.min(end, sampleCount); sample += 1) {
        let mono = 0;
        for (const channel of channelData) mono += channel[sample] / channelData.length;
        if (Math.abs(mono) > Math.abs(peak)) peak = mono;
      }
      raw.push(peak);
    }

    const sortedMagnitudes = raw.map(Math.abs).sort((a, b) => a - b);
    const normalization = sortedMagnitudes[Math.floor((sortedMagnitudes.length - 1) * 0.94)] || 1;
    waveformSegments = Array.from({ length: alphabet.length }, (_, segment) =>
      raw.slice(segment * columnCount, (segment + 1) * columnCount)
        .map((sample) => Math.max(-1, Math.min(1, sample / normalization))),
    );
    spectralBrightnessSegments = calculateSpectralBrightness(
      channelData,
      decoded.sampleRate,
      sampleCount,
    );
  } finally {
    await audioContext.close();
  }
}

async function loadFile(file) {
  setError("");
  if (!file || uploadInput.disabled) return;
  const isMp3 = file.type === "audio/mpeg" || /\.mp3$/i.test(file.name);
  if (!isMp3) {
    setError("Please choose an MP3 audio file.");
    uploadInput.value = "";
    return;
  }
  if (file.size === 0) {
    setError("That file is empty. Choose a different MP3.");
    uploadInput.value = "";
    return;
  }
  if (file.size > 100 * 1024 * 1024) {
    setError("This file is over 100 MB. Choose a smaller MP3 to continue.");
    uploadInput.value = "";
    return;
  }

  uploadInput.disabled = true;
  uploadButton.disabled = true;
  dropZone.classList.add("is-processing");
  try {
    await decodeAudio(file);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(file);
    audioPlayer.src = audioUrl;
    audioPlayer.hidden = false;
    audioPlayer.load();
    currentAudioName = file.name.replace(/\.mp3$/i, "");
    hasAudio = true;
    updateArtwork();
    uploadInput.value = "";
  } catch (error) {
    setError(error instanceof Error && error.name === "EncodingError"
      ? "This MP3 could not be decoded. It may be damaged or use an unsupported encoding."
      : error instanceof Error ? error.message : "Something went wrong while reading this audio file.");
    uploadInput.value = "";
  } finally {
    uploadInput.disabled = false;
    uploadButton.disabled = false;
    dropZone.classList.remove("is-processing");
  }
}

function concatenateBytes(chunks) {
  const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Uint8Array(length);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
}

function createPdf(jpegBytes, imageWidth, imageHeight) {
  const pageWidth = 1296;
  const pageHeight = 1728;
  const drawWidth = pageWidth;
  const drawHeight = pageWidth * imageHeight / imageWidth;
  const drawY = (pageHeight - drawHeight) / 2;
  const encoder = new TextEncoder();
  const content = `q\n${drawWidth} 0 0 ${drawHeight} 0 ${drawY} cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(content);
  const objectChunks = [
    encoder.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
    encoder.encode("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
    encoder.encode(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`),
    concatenateBytes([
      encoder.encode(`4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${imageWidth} /Height ${imageHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`),
      jpegBytes,
      encoder.encode("\nendstream\nendobj\n"),
    ]),
    concatenateBytes([
      encoder.encode(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`),
      contentBytes,
      encoder.encode("endstream\nendobj\n"),
    ]),
  ];

  const header = encoder.encode("%PDF-1.4\n");
  let cursor = header.length;
  const offsets = [0];
  for (const chunk of objectChunks) {
    offsets.push(cursor);
    cursor += chunk.length;
  }
  const xrefOffset = cursor;
  const xref = `xref\n0 ${objectChunks.length + 1}\n0000000000 65535 f \n${
    offsets.slice(1).map((offset) => `${offset.toString().padStart(10, "0")} 00000 n \n`).join("")
  }trailer\n<< /Size ${objectChunks.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return new Blob([header, ...objectChunks, encoder.encode(xref)], { type: "application/pdf" });
}

async function exportPoster() {
  exportButton.disabled = true;
  const originalLabel = exportButton.textContent;
  exportButton.textContent = "Preparing…";
  try {
    const exportCanvas = document.createElement("canvas");
    drawPoster(exportCanvas, 2, true);
    const dataUrl = exportCanvas.toDataURL("image/jpeg", 0.97);
    const jpegBytes = Uint8Array.from(atob(dataUrl.split(",")[1]), (character) => character.charCodeAt(0));
    const pdf = createPdf(jpegBytes, exportCanvas.width, exportCanvas.height);
    const downloadUrl = URL.createObjectURL(pdf);
    const link = document.createElement("a");
    link.href = downloadUrl;
    link.download = "wavetype-18x24-poster.pdf";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  } catch (error) {
    setError(error instanceof Error ? `Could not export the poster: ${error.message}` : "Could not export the poster.");
  } finally {
    exportButton.textContent = originalLabel;
    exportButton.disabled = false;
  }
}

uploadButton.addEventListener("click", () => uploadInput.click());
uploadInput.addEventListener("change", (event) => loadFile(event.target.files[0]));
fontSelect.addEventListener("change", updateArtwork);
boldToggle.addEventListener("click", () => {
  isBold = !isBold;
  boldToggle.setAttribute("aria-pressed", String(isBold));
  updateArtwork();
});
italicToggle.addEventListener("click", () => {
  isItalic = !isItalic;
  italicToggle.setAttribute("aria-pressed", String(isItalic));
  updateArtwork();
});
fontColor.addEventListener("input", updateArtwork);
exportButton.addEventListener("click", exportPoster);
window.addEventListener("beforeunload", () => {
  if (audioUrl) URL.revokeObjectURL(audioUrl);
});

for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.add("is-dragging");
  });
}
for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => {
    event.preventDefault();
    dropZone.classList.remove("is-dragging");
  });
}
dropZone.addEventListener("drop", (event) => loadFile(event.dataTransfer.files[0]));

function updatePage() {
  const isAboutPage = window.location.hash === "#about";
  homePage.hidden = isAboutPage;
  aboutPage.hidden = !isAboutPage;
  document.title = isAboutPage ? "About wavetype" : "wavetype";
  if (isAboutPage) window.scrollTo(0, 0);
}

window.addEventListener("hashchange", updatePage);
updateArtwork();
updatePage();
