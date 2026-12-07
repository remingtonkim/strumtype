(() => {
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("");
  const LINE_COUNT = 8;
  const LETTER_SOUND_DURATION = 1;
  const TYPING_SPACE_DURATION = 0.12;
  const ALPHABET_LETTER_GAP = 0.08;
  const PREVIOUS_LINE_COUNT = 10;
  const PROFILE_SAMPLES = 64;
  const STORAGE_KEY = "strumtype-alphabet-v2";
  const PDF_DESCRIPTION =
    "A font vertically and horizontally decomposed, representing notes and creating a new form of sound-based communication";
  const FONT_CHOICES = [
    { name: "Helvetica", family: "Helvetica, Arial, sans-serif" },
    { name: "Arial", family: "Arial, Helvetica, sans-serif" },
    { name: "Georgia", family: "Georgia, serif" },
    { name: "Times New Roman", family: "'Times New Roman', serif" },
    { name: "Courier New", family: "'Courier New', monospace" },
    { name: "Impact", family: "Impact, Haettenschweiler, sans-serif" },
    { name: "Blank", family: "blank" },
  ];
  const canvas = document.querySelector("#sheet");
  const context = canvas.getContext("2d");
  const fontSelect = document.querySelector("#font-select");
  const workspace = document.querySelector("#workspace");
  const alphabetTab = document.querySelector("#alphabet-tab");
  const typingTab = document.querySelector("#typing-tab");
  const alphabetActions = document.querySelector("#alphabet-actions");
  const alphabetSoundButton = document.querySelector("#play-alphabet-sound");
  const pauseAlphabetSoundButton = document.querySelector("#pause-alphabet-sound");
  const alphabetSpeedInput = document.querySelector("#alphabet-playback-speed");
  const alphabetSpeedValue = document.querySelector("#alphabet-speed-value");
  const typingInput = document.querySelector("#typing-input");
  const typingActions = document.querySelector("#typing-actions");
  const clearTypingTextButton = document.querySelector("#clear-typing-text");
  const typingSoundButton = document.querySelector("#play-typing-sound");
  const pauseTypingSoundButton = document.querySelector("#pause-typing-sound");
  const typingSpeedInput = document.querySelector("#typing-playback-speed");
  const typingSpeedValue = document.querySelector("#typing-speed-value");
  const workspaceHeading = document.querySelector("#workspace-heading");
  const currentLetterHeading = document.querySelector("#current-letter");
  const letterDescription = document.querySelector("#letter-description");
  const gridInstructions = document.querySelector("#grid-instructions");
  const editorInstructions = document.querySelector("#editor-instructions");
  const typingInstructions = document.querySelector("#typing-instructions");
  const backButton = document.querySelector("#back-to-alphabet");
  const playSoundButton = document.querySelector("#play-sound");
  const letterSpeedInput = document.querySelector("#letter-playback-speed");
  const letterSpeedValue = document.querySelector("#letter-speed-value");
  const removePointButton = document.querySelector("#remove-point");
  const resetLetterButton = document.querySelector("#reset-letter");
  const resetAllButton = document.querySelector("#reset-all");
  const exportButton = document.querySelector("#export-pdf");
  const exportFontButton = document.querySelector("#export-otf");
  const showLinesToggle = document.querySelector("#show-lines");
  const saveStatus = document.querySelector("#save-status");

  const letters = Object.fromEntries(LETTERS.map((letter) => [letter, createDefaultLetter(letter)]));
  let currentLetter = "A";
  let mode = "grid";
  let activeTab = "alphabet";
  let typingText = "";
  let typingCursorVisible = true;
  let typingBlinkTimer = null;
  let showLines = true;
  let selected = null;
  let drag = null;
  let saveTimer = null;
  let letterAudioContext = null;
  let alphabetAudioContext = null;
  let typingAudioContext = null;
  let letterPlaybackState = null;
  let alphabetPlaybackState = null;
  let typingPlaybackState = null;
  let canvasWidth = 0;
  let canvasHeight = 0;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
  }

  function createDefaultLetter(letter, fontFamily = fontSelect.value) {
    if (fontFamily === "blank") {
      return {
        baseLines: Array.from({ length: LINE_COUNT }, () =>
          Array.from({ length: PROFILE_SAMPLES }, (_, sampleIndex) => ({
            t: sampleIndex / (PROFILE_SAMPLES - 1),
            p: 0,
          }))
        ),
        sections: Array.from({ length: LINE_COUNT }, () => []),
      };
    }

    const source = document.createElement("canvas");
    const side = 192;
    source.width = side;
    source.height = side;
    const sourceContext = source.getContext("2d", { willReadFrequently: true });
    sourceContext.fillStyle = "#000";
    sourceContext.textAlign = "center";
    sourceContext.textBaseline = "middle";
    sourceContext.font = `400 146px ${fontFamily}`;
    sourceContext.fillText(letter, side / 2, side / 2, 164);

    const pixels = sourceContext.getImageData(0, 0, side, side).data;
    const firstX = 22;
    const lastX = side - firstX;
    const lines = Array.from({ length: LINE_COUNT }, (_, lineIndex) => {
      const x = firstX + (lastX - firstX) * lineIndex / (LINE_COUNT - 1);
      return Array.from({ length: PROFILE_SAMPLES }, (_, sampleIndex) => {
        const t = sampleIndex / (PROFILE_SAMPLES - 1);
        const y = 16 + t * (side - 32);
        let alpha = 0;
        let count = 0;
        for (let py = Math.floor(y - 2); py <= Math.ceil(y + 2); py += 1) {
          for (let px = Math.floor(x - 3); px <= Math.ceil(x + 3); px += 1) {
            if (px >= 0 && px < side && py >= 0 && py < side) {
              alpha += pixels[(py * side + px) * 4 + 3] / 255;
              count += 1;
            }
          }
        }
        const coverage = count ? alpha / count : 0;
        return { t, p: clamp(Math.pow(coverage, 0.62), 0, 1) };
      });
    });

    return { baseLines: lines, sections: Array.from({ length: LINE_COUNT }, () => []) };
  }

  function isProfileWithCount(lines, count) {
    return Array.isArray(lines) &&
      lines.length === count &&
      lines.every((line) =>
        Array.isArray(line) &&
        line.length >= 2 &&
        line.every((point) =>
          Number.isFinite(point.t) &&
          Number.isFinite(point.p) &&
          point.t >= 0 && point.t <= 1 &&
          point.p >= 0 && point.p <= 1
        )
      );
  }

  function isProfile(lines) {
    return isProfileWithCount(lines, LINE_COUNT);
  }

  function resampleProfileLines(lines) {
    return Array.from({ length: LINE_COUNT }, (_, lineIndex) => {
      const position = lineIndex * (lines.length - 1) / (LINE_COUNT - 1);
      const start = Math.floor(position);
      const end = Math.min(lines.length - 1, start + 1);
      const mix = position - start;
      return lines[start].map((point, sampleIndex) => ({
        t: point.t,
        p: point.p * (1 - mix) + lines[end][sampleIndex].p * mix,
      }));
    });
  }

  function validSectionsForCount(sections, count) {
    return Array.isArray(sections) &&
      sections.length === count &&
      sections.every((lineSections) =>
        Array.isArray(lineSections) &&
        lineSections.every((section) =>
          Number.isFinite(section.t) && section.t >= 0 && section.t <= 1 &&
          Number.isFinite(section.p) && section.p >= 0 && section.p <= 1 &&
          Number.isFinite(section.height) && section.height >= 0.02 && section.height <= 0.9
        )
      );
  }

  function resampleSections(sections) {
    return Array.from({ length: LINE_COUNT }, (_, lineIndex) => {
      const sourceIndex = Math.round(lineIndex * (sections.length - 1) / (LINE_COUNT - 1));
      const byRow = new Map();
      for (const section of sections[sourceIndex]) {
        const rowIndex = Math.round(section.t * (LINE_COUNT - 1));
        const migrated = { ...section, t: rowIndex / (LINE_COUNT - 1) };
        const existing = byRow.get(rowIndex);
        if (!existing || Math.abs(section.t - migrated.t) < existing.distance) {
          byRow.set(rowIndex, {
            section: migrated,
            distance: Math.abs(section.t - migrated.t),
          });
        }
      }
      return Array.from(byRow.values(), ({ section }) => section);
    });
  }

  function readSavedAlphabet() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
      if (!saved || typeof saved !== "object") return;
      const savedLetters = saved.alphabet || saved;
      if (typeof saved.showLines === "boolean") {
        showLines = saved.showLines;
        showLinesToggle.checked = showLines;
      }
      const savedFont = FONT_CHOICES.find((font) => font.family === saved.fontFamily);
      if (savedFont) fontSelect.value = savedFont.family;
      const needsFontMigration = !saved.alphabet || !savedFont;

      for (const letter of LETTERS) {
        const savedLetter = savedLetters[letter];
        if (!savedLetter || typeof savedLetter !== "object") {
          letters[letter] = createDefaultLetter(letter);
          continue;
        }
        const storedLines = savedLetter.baseLines || savedLetter.lines;
        const validCurrentLines = isProfile(storedLines);
        const validPreviousLines = isProfileWithCount(storedLines, PREVIOUS_LINE_COUNT);
        const baseLines = needsFontMigration
          ? createDefaultLetter(letter).baseLines
          : validCurrentLines
            ? storedLines
            : validPreviousLines
              ? resampleProfileLines(storedLines)
              : createDefaultLetter(letter).baseLines;
        const sections = savedLetter.sections;
        const validCurrentSections = validSectionsForCount(sections, LINE_COUNT);
        const validPreviousSections = validSectionsForCount(sections, PREVIOUS_LINE_COUNT);
        letters[letter] = {
          baseLines,
          sections: validCurrentSections
            ? sections
            : validPreviousSections
              ? resampleSections(sections)
              : Array.from({ length: LINE_COUNT }, () => []),
        };
      }
    } catch (error) {
      saveStatus.textContent = "Saved alphabet could not be read; using the preset letters.";
    }
  }

  function smoothFalloff(distance) {
    const amount = clamp(1 - distance, 0, 1);
    return amount * amount * (3 - 2 * amount);
  }

  function effectiveLines(letterData) {
    return letterData.baseLines.map((baseLine, lineIndex) =>
      baseLine.map((basePoint) => {
        let pressure = basePoint.p;
        for (const section of letterData.sections[lineIndex]) {
          const radius = section.height / 2;
          const falloff = smoothFalloff(Math.abs(basePoint.t - section.t) / radius);
          pressure += (section.p - pressure) * falloff;
        }
        return { t: basePoint.t, p: clamp(pressure, 0, 1) };
      })
    );
  }

  function saveAlphabet() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const saved = Object.fromEntries(LETTERS.map((letter) => {
        const letterData = letters[letter];
        return [letter, {
          baseLines: letterData.baseLines,
          sections: letterData.sections,
        }];
      }));
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          fontFamily: fontSelect.value,
          showLines,
          alphabet: saved,
        }));
        saveStatus.textContent = "Changes save automatically";
      } catch (error) {
        saveStatus.textContent = "Changes could not be saved in this browser.";
      }
    }, 140);
  }

  function profilePressure(profile, t) {
    const position = clamp(t, 0, 1) * (profile.length - 1);
    const start = Math.floor(position);
    const end = Math.min(profile.length - 1, start + 1);
    const mix = position - start;
    return profile[start].p * (1 - mix) + profile[end].p * mix;
  }

  function thickProfileSections(profile) {
    const sections = [];
    let sectionStart = null;
    for (let pointIndex = 0; pointIndex <= profile.length; pointIndex += 1) {
      const isThick = pointIndex < profile.length && profile[pointIndex].p > 0.02;
      if (isThick && sectionStart === null) {
        sectionStart = pointIndex;
      } else if (!isThick && sectionStart !== null) {
        const sectionEnd = pointIndex - 1;
        const startT = sectionStart === 0
          ? profile[sectionStart].t
          : (profile[sectionStart - 1].t + profile[sectionStart].t) / 2;
        const endT = sectionEnd === profile.length - 1
          ? profile[sectionEnd].t
          : (profile[sectionEnd].t + profile[sectionEnd + 1].t) / 2;
        sections.push({
          startT,
          endT,
        });
        sectionStart = null;
      }
    }
    return sections;
  }

  function profileSectionSlice(profile, section) {
    return [
      { t: section.startT, p: profilePressure(profile, section.startT) },
      ...profile.filter((point) => point.t > section.startT && point.t < section.endT),
      { t: section.endT, p: profilePressure(profile, section.endT) },
    ];
  }

  function metrics() {
    const firstX = canvasWidth * 0.09;
    const lastX = canvasWidth * 0.91;
    const gap = (lastX - firstX) / (LINE_COUNT - 1);
    return {
      firstX,
      gap,
      top: canvasHeight * 0.08,
      bottom: canvasHeight * 0.9,
      minWidth: Math.max(2, gap * 0.035),
      maxWidth: gap * 0.76,
    };
  }

  function lineX(lineIndex, layout) {
    return layout.firstX + layout.gap * lineIndex;
  }

  function lineY(t, layout) {
    return layout.top + t * (layout.bottom - layout.top);
  }

  function pointWidth(p, layout) {
    return layout.minWidth + p * (layout.maxWidth - layout.minWidth);
  }

  function drawProfileLine(profile, x, layout, targetContext = context, includeLines = showLines) {
    const points = profile.map((point) => ({
      y: lineY(point.t, layout),
      width: includeLines || point.p > 0.02 ? pointWidth(point.p, layout) : 0,
    }));
    targetContext.beginPath();
    targetContext.moveTo(x - points[0].width / 2, points[0].y);
    for (const point of points) targetContext.lineTo(x - point.width / 2, point.y);
    for (const point of [...points].reverse()) targetContext.lineTo(x + point.width / 2, point.y);
    targetContext.closePath();
    targetContext.fill();
  }

  function drawPlaybackHighlight(
    targetContext,
    profile,
    lineIndex,
    layout,
    x,
    letter,
    characterIndex = null,
    playbackChannel = characterIndex === null ? "letter" : "typing"
  ) {
    const note = getPlaybackState(playbackChannel)?.activeNote;
    if (
      !note ||
      note.lineIndex !== lineIndex ||
      note.letter !== letter ||
      note.typingIndex !== characterIndex
    ) return;

    targetContext.save();
    targetContext.fillStyle = "#add8e6";
    note.sections.forEach((section) => {
      drawProfileLine(
        profileSectionSlice(profile, section),
        x,
        layout,
        targetContext,
        true
      );
    });
    targetContext.restore();
  }

  function selectedHandlePosition(section, lineIndex, layout, handle) {
    const x = lineX(lineIndex, layout);
    const y = lineY(section.t, layout);
    const radius = section.height / 2 * (layout.bottom - layout.top);
    if (handle === "width") {
      return { x: x + pointWidth(section.p, layout) / 2 + 5 + layout.gap * 0.17 * section.p, y };
    }
    if (handle === "height") return { x: x - layout.gap * 0.16, y: y - radius };
    return { x, y };
  }

  function drawHandle(x, y, label) {
    context.beginPath();
    context.arc(x, y, 8, 0, Math.PI * 2);
    context.fillStyle = "#fff";
    context.fill();
    context.strokeStyle = "#000";
    context.lineWidth = 1.5;
    context.stroke();
    context.fillStyle = "#000";
    context.font = "600 8px Helvetica, Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(label, x, y + 0.5);
  }

  function drawSelected(layout, letterData) {
    if (!selected || selected.letter !== currentLetter) return;
    const section = letterData.sections[selected.lineIndex]?.[selected.sectionIndex];
    if (!section) return;

    const center = selectedHandlePosition(section, selected.lineIndex, layout, "center");
    const width = selectedHandlePosition(section, selected.lineIndex, layout, "width");
    const height = selectedHandlePosition(section, selected.lineIndex, layout, "height");
    const heightExtent = section.height / 2 * (layout.bottom - layout.top);
    const linePosition = lineX(selected.lineIndex, layout);

    context.save();
    context.strokeStyle = "#747474";
    context.lineWidth = 1;
    context.setLineDash([3, 4]);
    context.beginPath();
    context.moveTo(linePosition - layout.gap * 0.16, center.y - heightExtent);
    context.lineTo(linePosition - layout.gap * 0.16, center.y + heightExtent);
    context.moveTo(center.x + pointWidth(section.p, layout) / 2, center.y);
    context.lineTo(width.x - 8, width.y);
    context.stroke();
    context.restore();

    context.beginPath();
    context.arc(center.x, center.y, 5, 0, Math.PI * 2);
    context.fillStyle = "#c8ed70";
    context.fill();
    context.strokeStyle = "#000";
    context.lineWidth = 1;
    context.stroke();
    drawHandle(width.x, width.y, "W");
    drawHandle(height.x, height.y, "H");
  }

  function drawEditor() {
    const layout = metrics();
    const letterData = letters[currentLetter];
    const profiles = effectiveLines(letterData);

    context.strokeStyle = "#e3e1dc";
    context.lineWidth = 1;
    context.setLineDash([2, 5]);
    for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
      const x = lineX(lineIndex, layout);
      context.beginPath();
      context.moveTo(x, layout.top);
      context.lineTo(x, layout.bottom);
      context.stroke();
    }
    for (let rowIndex = 0; rowIndex < LINE_COUNT; rowIndex += 1) {
      const y = lineY(rowIndex / (LINE_COUNT - 1), layout);
      context.beginPath();
      context.moveTo(layout.firstX, y);
      context.lineTo(layout.firstX + layout.gap * (LINE_COUNT - 1), y);
      context.stroke();
    }
    context.setLineDash([]);

    context.fillStyle = "#000";
    for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
      drawProfileLine(profiles[lineIndex], lineX(lineIndex, layout), layout, context, showLines);
      drawPlaybackHighlight(
        context,
        profiles[lineIndex],
        lineIndex,
        layout,
        lineX(lineIndex, layout),
        currentLetter
      );
    }

    context.fillStyle = "#777";
    context.font = "10px Helvetica, Arial, sans-serif";
    context.textAlign = "center";
    context.textBaseline = "top";
    for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
      context.fillText(String(lineIndex + 1).padStart(2, "0"), lineX(lineIndex, layout), layout.bottom + 10);
    }

    context.textAlign = "right";
    context.textBaseline = "middle";
    for (let rowIndex = 0; rowIndex < LINE_COUNT; rowIndex += 1) {
      const y = lineY(rowIndex / (LINE_COUNT - 1), layout);
      context.fillText(String(rowIndex + 1), layout.firstX - 10, y);
      context.strokeStyle = "#777";
      context.beginPath();
      context.moveTo(layout.firstX - 5, y);
      context.lineTo(layout.firstX, y);
      context.stroke();
    }

    drawSelected(layout, letterData);
    removePointButton.disabled = !selected || selected.letter !== currentLetter;
  }

  function alphabetGridLayout(width = canvasWidth, height = canvasHeight) {
    const columns = 6;
    const rows = Math.ceil(LETTERS.length / columns);
    return {
      columns,
      rows,
      cellWidth: width / columns,
      cellHeight: height / rows,
    };
  }

  function alphabetCellPosition(index, layout) {
    const row = Math.floor(index / layout.columns);
    const column = index % layout.columns;
    const lettersInRow = Math.min(layout.columns, LETTERS.length - row * layout.columns);
    return gridCellPosition(row, column, lettersInRow, layout);
  }

  function alphabetLineMetrics(cellWidth) {
    const gap = cellWidth / LINE_COUNT;
    return {
      gap,
      minWidth: Math.max(1, gap * 0.09),
      maxWidth: gap * 0.82,
    };
  }

  function gridCellPosition(row, column, columnsInRow, layout) {
    return {
      x: (layout.columns - columnsInRow) * layout.cellWidth / 2 + column * layout.cellWidth,
      y: row * layout.cellHeight,
    };
  }

  function drawAlphabetGrid(targetContext = context, width = canvasWidth, height = canvasHeight) {
    const layout = alphabetGridLayout(width, height);
    const lineMetrics = alphabetLineMetrics(layout.cellWidth);
    const { gap: lineGap, minWidth: lineWidth } = lineMetrics;

    targetContext.fillStyle = "#000";
    LETTERS.forEach((letter, index) => {
      const { x, y } = alphabetCellPosition(index, layout);
      const lineLayout = {
        top: y,
        bottom: y + layout.cellHeight,
        minWidth: lineMetrics.minWidth,
        maxWidth: lineMetrics.maxWidth,
      };
      const profiles = effectiveLines(letters[letter]);
      const firstX = x + lineGap / 2;

      profiles.forEach((profile, lineIndex) => {
        drawProfileLine(profile, firstX + lineIndex * lineGap, lineLayout, targetContext, showLines);
        drawPlaybackHighlight(
          targetContext,
          profile,
          lineIndex,
          lineLayout,
          firstX + lineIndex * lineGap,
          letter,
          index,
          "alphabet"
        );
      });
    });

    const lastRow = layout.rows - 1;
    const lettersInLastRow = LETTERS.length - lastRow * layout.columns;
    const firstLetterColumn = (layout.columns - lettersInLastRow) / 2;
    if (showLines) {
      targetContext.fillStyle = "#000";
      for (let column = 0; column < layout.columns; column += 1) {
        if (column >= firstLetterColumn && column < firstLetterColumn + lettersInLastRow) continue;
        const { x, y } = gridCellPosition(lastRow, column, layout.columns, layout);
        for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
          const lineX = x + (lineIndex + 0.5) * lineGap;
          targetContext.fillRect(lineX - lineWidth / 2, y, lineWidth, layout.cellHeight);
        }
      }
    }
  }

  function letterAtGridPoint(point) {
    const layout = alphabetGridLayout();
    const index = LETTERS.findIndex((letter, letterIndex) => {
      const { x, y } = alphabetCellPosition(letterIndex, layout);
      return point.x >= x && point.x <= x + layout.cellWidth &&
        point.y >= y && point.y <= y + layout.cellHeight;
    });
    return index >= 0 ? LETTERS[index] : null;
  }

  function typingCellLayout(itemCount, width, height) {
    const columns = Math.min(8, Math.max(1, itemCount));
    const rows = Math.ceil(itemCount / columns);
    const padding = Math.min(width, height) * 0.06;
    const cellSize = Math.min(
      (width - padding * 2) / columns,
      (height - padding * 2) / rows
    );
    return {
      columns,
      cellSize,
      left: (width - columns * cellSize) / 2,
      top: (height - rows * cellSize) / 2,
    };
  }

  function drawTypingLetter(targetContext, letter, x, y, cellSize, characterIndex) {
    const metrics = alphabetLineMetrics(cellSize);
    const layout = {
      top: y,
      bottom: y + cellSize,
      minWidth: metrics.minWidth,
      maxWidth: metrics.maxWidth,
    };
    const profiles = effectiveLines(letters[letter]);
    profiles.forEach((profile, lineIndex) => {
      const lineX = x + metrics.gap / 2 + metrics.gap * lineIndex;
      drawProfileLine(
        profile,
        lineX,
        layout,
        targetContext,
        showLines
      );
      drawPlaybackHighlight(
        targetContext,
        profile,
        lineIndex,
        layout,
        lineX,
        letter,
        characterIndex
      );
    });
  }

  function drawTypingSpace(targetContext, x, y, cellSize) {
    if (!showLines) return;
    const metrics = alphabetLineMetrics(cellSize);
    targetContext.fillStyle = "#000";
    for (let lineIndex = 0; lineIndex < LINE_COUNT; lineIndex += 1) {
      const lineX = x + (lineIndex + 0.5) * metrics.gap;
      targetContext.fillRect(lineX - metrics.minWidth / 2, y, metrics.minWidth, cellSize);
    }
  }

  function drawTypedText(targetContext = context, width = canvasWidth, height = canvasHeight, includeCursor = true) {
    const characters = Array.from(typingText);
    if (targetContext === context) canvas.setAttribute("aria-valuetext", typingText);
    const itemCount = Math.max(1, characters.length + (includeCursor ? 1 : 0));
    const layout = typingCellLayout(itemCount, width, height);
    targetContext.fillStyle = "#000";

    characters.forEach((character, index) => {
      const column = index % layout.columns;
      const row = Math.floor(index / layout.columns);
      const x = layout.left + column * layout.cellSize;
      const y = layout.top + row * layout.cellSize;
      if (character === " ") {
        drawTypingSpace(targetContext, x, y, layout.cellSize);
      } else {
        drawTypingLetter(targetContext, character, x, y, layout.cellSize, index);
      }
    });

    if (includeCursor && typingCursorVisible) {
      const index = characters.length;
      const column = index % layout.columns;
      const row = Math.floor(index / layout.columns);
      const x = layout.left + column * layout.cellSize;
      const y = layout.top + row * layout.cellSize;
      const cursorWidth = layout.cellSize * 0.42;
      const cursorHeight = Math.max(1, layout.cellSize * 0.015);
      targetContext.fillRect(
        x + (layout.cellSize - cursorWidth) / 2,
        y + layout.cellSize * 0.84,
        cursorWidth,
        cursorHeight
      );
    }
  }

  function render() {
    const bounds = canvas.getBoundingClientRect();
    const pixelRatio = window.devicePixelRatio || 1;
    const width = Math.max(1, Math.round(bounds.width * pixelRatio));
    const height = Math.max(1, Math.round(bounds.height * pixelRatio));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    canvasWidth = bounds.width;
    canvasHeight = bounds.height;
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.clearRect(0, 0, canvasWidth, canvasHeight);

    if (activeTab === "typing") {
      drawTypedText();
      removePointButton.disabled = true;
      return;
    }

    if (mode === "grid") {
      drawAlphabetGrid();
      removePointButton.disabled = true;
      return;
    }

    drawEditor();
  }

  function selectLetter(letter) {
    if (alphabetPlaybackState) pausePlaybackState("alphabet");
    if (letterPlaybackState?.paused && letterPlaybackState.letter !== letter) {
      discardPausedLetterPlayback();
    }
    drag = null;
    currentLetter = letter;
    selected = null;
    mode = "edit";
    workspace.dataset.mode = mode;
    workspaceHeading.hidden = false;
    alphabetActions.hidden = true;
    gridInstructions.hidden = true;
    editorInstructions.hidden = false;
    backButton.hidden = false;
    canvas.style.cursor = "crosshair";
    currentLetterHeading.textContent = letter;
    letterDescription.textContent = `${fontSelect.selectedOptions[0].text} · ${LINE_COUNT} vertical lines`;
    canvas.setAttribute("aria-label", `Letter ${letter} made from ${LINE_COUNT} adjustable vertical lines`);
    updatePlaybackButtons();
    render();
  }

  function showAlphabetGrid() {
    drag = null;
    selected = null;
    mode = "grid";
    workspace.dataset.mode = mode;
    workspaceHeading.hidden = true;
    alphabetActions.hidden = activeTab !== "alphabet";
    gridInstructions.hidden = false;
    editorInstructions.hidden = true;
    backButton.hidden = true;
    canvas.style.cursor = "default";
    canvas.setAttribute("aria-label", "Alphabet grid with 26 letterforms. Select a letter to edit.");
    render();
  }

  function selectTab(tab) {
    if (tab !== activeTab) pauseAllPlaybackForTabSwitch();
    activeTab = tab;
    const isTyping = tab === "typing";
    alphabetTab.setAttribute("aria-selected", String(!isTyping));
    typingTab.setAttribute("aria-selected", String(isTyping));
    workspace.setAttribute("aria-label", isTyping ? "Typing" : "Alphabet");

    if (typingBlinkTimer) {
      window.clearInterval(typingBlinkTimer);
      typingBlinkTimer = null;
    }

    if (isTyping) {
      workspaceHeading.hidden = true;
      gridInstructions.hidden = true;
      editorInstructions.hidden = true;
      typingActions.hidden = false;
      alphabetActions.hidden = true;
      typingInstructions.hidden = false;
      canvas.style.cursor = "text";
      canvas.setAttribute("aria-label", "Typing preview. Type capital letters A to Z; spaces make eight thin lines.");
      typingCursorVisible = true;
      typingBlinkTimer = window.setInterval(() => {
        typingCursorVisible = !typingCursorVisible;
        render();
      }, 500);
      typingInput.hidden = false;
      typingInput.tabIndex = 0;
      typingInput.setAttribute("aria-hidden", "false");
      updatePlaybackButtons();
      focusTypingInput();
      return;
    }

    typingActions.hidden = true;
    alphabetActions.hidden = false;
    typingInstructions.hidden = true;
    typingInput.blur();
    typingInput.hidden = true;
    typingInput.tabIndex = -1;
    typingInput.setAttribute("aria-hidden", "true");
    canvas.setAttribute("role", "application");
    canvas.removeAttribute("aria-multiline");
    updatePlaybackButtons();
    showAlphabetGrid();
  }

  function focusTypingInput() {
    if (activeTab !== "typing") return;
    typingCursorVisible = true;
    typingInput.focus({ preventScroll: true });
    render();
  }

  function letterSoundEvents(
    letter,
    offset,
    typingIndex = null,
    letterDuration = LETTER_SOUND_DURATION
  ) {
    const profiles = effectiveLines(letters[letter]);
    const activeLines = profiles.flatMap((profile, lineIndex) => {
      const sections = thickProfileSections(profile);
      return sections.length ? [{ lineIndex, profile, sections }] : [];
    });
    const events = [];
    const lineDuration = activeLines.length
      ? letterDuration / activeLines.length
      : letterDuration;
    activeLines.forEach(({ lineIndex, profile, sections }, sequenceIndex) => {
      events.push({
        letter,
        lineIndex,
        sections,
        typingIndex,
        start: offset + sequenceIndex * lineDuration,
        duration: lineDuration,
        notes: Array.from({ length: 25 }, (_, pitchIndex) => {
          const midiNote = 84 - pitchIndex;
          const t = pitchIndex / 24;
          const width = profilePressure(profile, t);
          return {
            frequency: 440 * 2 ** ((midiNote - 69) / 12),
            width,
          };
        }).filter((note) => note.width > 0.02),
      });
    });
    return events;
  }

  function updatePlaybackButtons() {
    const letterIsPlaying = Boolean(letterPlaybackState && !letterPlaybackState.paused);
    const isAlphabetPlayback = Boolean(alphabetPlaybackState);
    const isTypingPlayback = Boolean(typingPlaybackState);
    const canResumeLetter = letterPlaybackState?.paused &&
      letterPlaybackState.letter === currentLetter;
    playSoundButton.disabled = letterIsPlaying || Boolean(letterPlaybackState?.pauseTransition);
    alphabetSoundButton.disabled = isAlphabetPlayback;
    typingSoundButton.disabled = isTypingPlayback || typingText.length === 0;
    clearTypingTextButton.disabled = isTypingPlayback || typingText.length === 0;
    letterSpeedInput.disabled = Boolean(letterPlaybackState);
    alphabetSpeedInput.disabled = isAlphabetPlayback;
    typingSpeedInput.disabled = isTypingPlayback;
    pauseAlphabetSoundButton.hidden = !isAlphabetPlayback;
    pauseAlphabetSoundButton.disabled =
      !isAlphabetPlayback ||
      alphabetPlaybackState.pauseTransition ||
      !alphabetPlaybackState.ready;
    pauseAlphabetSoundButton.textContent = isAlphabetPlayback && alphabetPlaybackState.paused
      ? "Resume"
      : "Pause";
    pauseTypingSoundButton.hidden = !isTypingPlayback;
    pauseTypingSoundButton.disabled =
      !isTypingPlayback ||
      typingPlaybackState.pauseTransition ||
      !typingPlaybackState.ready;
    pauseTypingSoundButton.textContent = isTypingPlayback && typingPlaybackState.paused
      ? "Resume"
      : "Pause";
    playSoundButton.textContent = letterIsPlaying
      ? "Playing…"
      : canResumeLetter ? "Resume" : "Play Sound";
    alphabetSoundButton.textContent = isAlphabetPlayback
      ? alphabetPlaybackState.paused ? "Paused" : "Playing…"
      : "Play Alphabet";
    typingSoundButton.textContent = isTypingPlayback
      ? typingPlaybackState.paused ? "Paused" : "Playing…"
      : "Play Sound";
  }

  function getPlaybackState(playbackChannel) {
    if (playbackChannel === "alphabet") return alphabetPlaybackState;
    if (playbackChannel === "typing") return typingPlaybackState;
    return letterPlaybackState;
  }

  function setPlaybackState(playbackChannel, state) {
    if (playbackChannel === "alphabet") alphabetPlaybackState = state;
    else if (playbackChannel === "typing") typingPlaybackState = state;
    else letterPlaybackState = state;
  }

  function getAudioContext(playbackChannel) {
    if (playbackChannel === "alphabet") {
      if (!alphabetAudioContext) alphabetAudioContext = new window.AudioContext();
      return alphabetAudioContext;
    }
    if (playbackChannel === "typing") {
      if (!typingAudioContext) typingAudioContext = new window.AudioContext();
      return typingAudioContext;
    }
    if (!letterAudioContext) letterAudioContext = new window.AudioContext();
    return letterAudioContext;
  }

  function schedulePlaybackEnd(playbackChannel) {
    const state = getPlaybackState(playbackChannel);
    if (!state || state.paused) return;
    if (state.endTimer !== null) window.clearTimeout(state.endTimer);
    const remaining = Math.max(
      0,
      state.duration - (state.context.currentTime - state.startTime)
    );
    state.endTimer = window.setTimeout(
      () => finishSoundPlayback(playbackChannel),
      Math.ceil(remaining * 1000) + 75
    );
  }

  function finishSoundPlayback(playbackChannel) {
    const state = getPlaybackState(playbackChannel);
    if (!state) return;
    if (state.frame !== null) {
      window.cancelAnimationFrame(state.frame);
      state.frame = null;
    }
    if (state.endTimer !== null) {
      window.clearTimeout(state.endTimer);
      state.endTimer = null;
    }
    setPlaybackState(playbackChannel, null);
    updatePlaybackButtons();
    render();
    if (playbackChannel === "typing") focusTypingInput();
  }

  function updatePlaybackDisplay(playbackChannel) {
    const state = getPlaybackState(playbackChannel);
    if (!state || state.paused) return;
    const elapsed = state.context.currentTime - state.startTime;
    if (elapsed >= state.duration) {
      finishSoundPlayback(playbackChannel);
      return;
    }

    while (
      state.nextEventIndex < state.events.length &&
      state.events[state.nextEventIndex].start +
        state.events[state.nextEventIndex].duration <= elapsed
    ) {
      state.nextEventIndex += 1;
    }
    const nextEvent = state.events[state.nextEventIndex];
    const currentNote = nextEvent &&
      nextEvent.start <= elapsed &&
      elapsed < nextEvent.start + nextEvent.duration
      ? nextEvent
      : null;
    if (state.activeNote !== currentNote) {
      state.activeNote = currentNote;
      render();
    }
    state.frame = window.requestAnimationFrame(() => updatePlaybackDisplay(playbackChannel));
  }

  async function playSoundSequence(events, duration, button, letter = null) {
    const playbackChannel = button === playSoundButton
      ? "letter"
      : button === alphabetSoundButton ? "alphabet" : "typing";
    if (getPlaybackState(playbackChannel)) return;
    if (!window.AudioContext) {
      saveStatus.textContent = "Audio playback is not supported in this browser.";
      return;
    }

    let state;
    try {
      const context = getAudioContext(playbackChannel);
      state = {
        button,
        context,
        duration,
        events,
        letter,
        nextEventIndex: 0,
        activeNote: null,
        frame: null,
        endTimer: null,
        paused: false,
        pauseTransition: false,
        pauseRequested: false,
        ready: false,
        startTime: 0,
      };
      setPlaybackState(playbackChannel, state);
      updatePlaybackButtons();
      await context.resume();
      if (getPlaybackState(playbackChannel) !== state) return;

      const firstNoteTime = context.currentTime + 0.025;
      events.forEach((event) => {
        const startTime = firstNoteTime + event.start;
        const endTime = startTime + event.duration;
        const voiceVolume = event.notes.length
          ? 0.16 / Math.sqrt(event.notes.length)
          : 0;
        event.notes.forEach(({ frequency, width }) => {
          const oscillator = context.createOscillator();
          const gain = context.createGain();
          oscillator.type = "sine";
          oscillator.frequency.setValueAtTime(frequency, startTime);
          gain.gain.setValueAtTime(0.0001, startTime);
          gain.gain.linearRampToValueAtTime(
            voiceVolume * width,
            startTime + Math.min(0.008, event.duration / 3)
          );
          gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
          oscillator.connect(gain);
          gain.connect(context.destination);
          oscillator.start(startTime);
          oscillator.stop(endTime + 0.005);
          oscillator.addEventListener("ended", () => {
            oscillator.disconnect();
            gain.disconnect();
          }, { once: true });
        });
      });

      state.startTime = firstNoteTime;
      state.ready = true;
      updatePlaybackButtons();
      if (state.pauseRequested) {
        state.pauseRequested = false;
        await pausePlaybackState(playbackChannel);
      } else {
        state.frame = window.requestAnimationFrame(() => updatePlaybackDisplay(playbackChannel));
        schedulePlaybackEnd(playbackChannel);
      }
    } catch (error) {
      if (!state || getPlaybackState(playbackChannel) === state) {
        setPlaybackState(playbackChannel, null);
      }
      updatePlaybackButtons();
      render();
      saveStatus.textContent = error instanceof Error
        ? `Audio playback failed: ${error.message}`
        : "Audio playback failed.";
    }
  }

  function playLetterSound() {
    if (letterPlaybackState?.paused) {
      if (letterPlaybackState.letter !== currentLetter) {
        discardPausedLetterPlayback();
      } else {
        return resumePlaybackState("letter");
      }
    }
    const duration = LETTER_SOUND_DURATION / Number(letterSpeedInput.value);
    return playSoundSequence(
      letterSoundEvents(currentLetter, 0, null, duration),
      duration,
      playSoundButton,
      currentLetter
    );
  }

  function playTypedSound() {
    const characters = Array.from(typingText);
    const events = [];
    const letterDuration = LETTER_SOUND_DURATION / Number(typingSpeedInput.value);
    let offset = 0;
    characters.forEach((character, index) => {
      if (character !== " ") {
        events.push(...letterSoundEvents(character, offset, index, letterDuration));
        offset += letterDuration;
      } else {
        offset += TYPING_SPACE_DURATION;
      }
    });
    return playSoundSequence(
      events,
      offset,
      typingSoundButton
    );
  }

  function playAlphabetSound() {
    const events = [];
    const letterDuration = LETTER_SOUND_DURATION / Number(alphabetSpeedInput.value);
    let offset = 0;
    LETTERS.forEach((letter, index) => {
      events.push(...letterSoundEvents(letter, offset, index, letterDuration));
      offset += letterDuration;
      if (index < LETTERS.length - 1) offset += ALPHABET_LETTER_GAP;
    });
    return playSoundSequence(events, offset, alphabetSoundButton);
  }

  function clearTypingText() {
    typingText = "";
    typingInput.value = "";
    typingCursorVisible = true;
    updatePlaybackButtons();
    render();
    focusTypingInput();
  }

  async function pausePlaybackState(playbackChannel) {
    const state = getPlaybackState(playbackChannel);
    if (
      !state ||
      state.paused ||
      state.pauseTransition
    ) return;

    if (!state.ready) {
      state.pauseRequested = true;
      return;
    }
    state.pauseTransition = true;
    state.paused = true;
    if (state.frame !== null) {
      window.cancelAnimationFrame(state.frame);
      state.frame = null;
    }
    if (state.endTimer !== null) {
      window.clearTimeout(state.endTimer);
      state.endTimer = null;
    }
    updatePlaybackButtons();

    try {
      await state.context.suspend();
      if (getPlaybackState(playbackChannel) !== state) return;
      state.pauseRequested = false;
      if (state.context.currentTime - state.startTime >= state.duration) {
        finishSoundPlayback(playbackChannel);
        return;
      }
      state.pauseTransition = false;
      updatePlaybackButtons();
    } catch (error) {
      if (getPlaybackState(playbackChannel) !== state) return;
      state.paused = false;
      state.pauseTransition = false;
      state.pauseRequested = false;
      state.frame = window.requestAnimationFrame(() => updatePlaybackDisplay(playbackChannel));
      schedulePlaybackEnd(playbackChannel);
      updatePlaybackButtons();
      saveStatus.textContent = error instanceof Error
        ? `Audio playback control failed: ${error.message}`
        : "Audio playback control failed.";
    }
  }

  async function resumePlaybackState(playbackChannel) {
    const state = getPlaybackState(playbackChannel);
    if (!state || !state.paused || !state.ready || state.pauseTransition) return;
    state.pauseTransition = true;
    updatePlaybackButtons();
    try {
      await state.context.resume();
      if (getPlaybackState(playbackChannel) !== state) return;
      if (state.pauseRequested) {
        state.pauseRequested = false;
        state.paused = false;
        state.pauseTransition = false;
        await pausePlaybackState(playbackChannel);
        return;
      }
      state.paused = false;
      state.pauseTransition = false;
      state.frame = window.requestAnimationFrame(() => updatePlaybackDisplay(playbackChannel));
      schedulePlaybackEnd(playbackChannel);
      updatePlaybackButtons();
    } catch (error) {
      if (getPlaybackState(playbackChannel) !== state) return;
      state.pauseTransition = false;
      state.pauseRequested = false;
      updatePlaybackButtons();
      saveStatus.textContent = error instanceof Error
        ? `Audio playback control failed: ${error.message}`
        : "Audio playback control failed.";
    }
  }

  function toggleTypingPlaybackPause() {
    if (!typingPlaybackState?.ready || typingPlaybackState.pauseTransition) return;
    return typingPlaybackState.paused
      ? resumePlaybackState("typing")
      : pausePlaybackState("typing");
  }

  function toggleAlphabetPlaybackPause() {
    if (
      !alphabetPlaybackState?.ready ||
      alphabetPlaybackState.pauseTransition
    ) return;
    return alphabetPlaybackState.paused
      ? resumePlaybackState("alphabet")
      : pausePlaybackState("alphabet");
  }

  function pauseAllPlaybackForTabSwitch() {
    ["letter", "alphabet", "typing"].forEach((playbackChannel) => {
      const state = getPlaybackState(playbackChannel);
      if (!state) return;
      if (state.pauseTransition) {
        state.pauseRequested = true;
        return;
      }
      if (state.paused) return;
      if (!state.ready) {
        state.pauseRequested = true;
        return;
      }
      pausePlaybackState(playbackChannel);
    });
  }

  function discardPausedLetterPlayback() {
    const state = letterPlaybackState;
    if (!state?.paused) return;
    if (state.frame !== null) window.cancelAnimationFrame(state.frame);
    if (state.endTimer !== null) window.clearTimeout(state.endTimer);
    letterPlaybackState = null;
    const previousContext = letterAudioContext;
    letterAudioContext = null;
    updatePlaybackButtons();
    if (previousContext && previousContext.state !== "closed") {
      previousContext.close().catch((error) => {
        saveStatus.textContent = error instanceof Error
          ? `Audio playback cleanup failed: ${error.message}`
          : "Audio playback cleanup failed.";
      });
    }
  }

  function changeFont() {
    const font = FONT_CHOICES.find((choice) => choice.family === fontSelect.value);
    if (!font) return;
    for (const letter of LETTERS) {
      const defaultLetter = createDefaultLetter(letter, font.family);
      letters[letter].baseLines = defaultLetter.baseLines;
      if (font.family === "blank") letters[letter].sections = defaultLetter.sections;
    }
    drag = null;
    selected = null;
    letterDescription.textContent = `${font.name} · ${LINE_COUNT} vertical lines`;
    saveAlphabet();
    render();
  }

  function canvasPoint(event) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function findPointOrHandle(point) {
    const layout = metrics();
    const sections = letters[currentLetter].sections;
    let nearest = null;
    let nearestDistance = Infinity;

    sections.forEach((lineSections, lineIndex) => {
      lineSections.forEach((section, sectionIndex) => {
        for (const handle of ["width", "height", "center"]) {
          const position = selectedHandlePosition(section, lineIndex, layout, handle);
          const distance = Math.hypot(point.x - position.x, point.y - position.y);
          const threshold = handle === "center" ? 11 : 13;
          if (distance <= threshold && distance < nearestDistance) {
            nearest = { lineIndex, sectionIndex, handle };
            nearestDistance = distance;
          }
        }
      });
    });
    return nearest;
  }

  function addSection(point) {
    const layout = metrics();
    const lineIndex = clamp(Math.round((point.x - layout.firstX) / layout.gap), 0, LINE_COUNT - 1);
    const yFraction = clamp((point.y - layout.top) / (layout.bottom - layout.top), 0, 1);
    const rowIndex = Math.round(yFraction * (LINE_COUNT - 1));
    const t = rowIndex / (LINE_COUNT - 1);
    const sections = letters[currentLetter].sections[lineIndex];
    const existingIndex = sections.findIndex((section) =>
      Math.round(section.t * (LINE_COUNT - 1)) === rowIndex
    );
    if (existingIndex >= 0) {
      selected = { letter: currentLetter, lineIndex, sectionIndex: existingIndex };
      render();
      return;
    }
    const profile = letters[currentLetter].baseLines[lineIndex];
    const section = {
      t,
      p: clamp(profilePressure(profile, t) + 0.35, 0, 1),
      height: 0.18,
    };
    sections.push(section);
    selected = { letter: currentLetter, lineIndex, sectionIndex: sections.length - 1 };
    saveAlphabet();
    render();
  }

  function onPointerDown(event) {
    if (activeTab === "typing") {
      typingInput.focus();
      return;
    }

    const point = canvasPoint(event);
    if (mode === "grid") {
      const letter = letterAtGridPoint(point);
      if (letter) selectLetter(letter);
      return;
    }

    const hit = findPointOrHandle(point);
    if (!hit) {
      addSection(point);
      return;
    }

    selected = { letter: currentLetter, lineIndex: hit.lineIndex, sectionIndex: hit.sectionIndex };
    if (hit.handle !== "center") {
      const section = letters[currentLetter].sections[hit.lineIndex][hit.sectionIndex];
      drag = {
        ...selected,
        handle: hit.handle,
        pointerId: event.pointerId,
        startX: point.x,
        startPressure: section.p,
      };
      canvas.setPointerCapture(event.pointerId);
    }
    render();
  }

  function onPointerMove(event) {
    if (activeTab === "typing") return;
    if (mode === "grid") {
      canvas.style.cursor = letterAtGridPoint(canvasPoint(event)) ? "pointer" : "default";
      return;
    }
    if (!drag || drag.pointerId !== event.pointerId) return;
    const point = canvasPoint(event);
    const layout = metrics();
    const section = letters[drag.letter]?.sections?.[drag.lineIndex]?.[drag.sectionIndex];
    if (!section) {
      drag = null;
      return;
    }
    if (drag.handle === "width") {
      const pressureRange = (layout.maxWidth - layout.minWidth) / 2 + layout.gap * 0.17;
      section.p = clamp(drag.startPressure + (point.x - drag.startX) / pressureRange, 0, 1);
    } else {
      const t = clamp((point.y - layout.top) / (layout.bottom - layout.top), 0, 1);
      const radius = Math.max(0.01, section.t - t);
      section.height = clamp(radius * 2, 0.02, 0.9);
    }
    saveAlphabet();
    render();
  }

  function onPointerUp(event) {
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag = null;
    saveAlphabet();
    render();
  }

  function removeSelectedPoint() {
    if (!selected || selected.letter !== currentLetter) return;
    const sections = letters[currentLetter].sections[selected.lineIndex];
    sections.splice(selected.sectionIndex, 1);
    drag = null;
    selected = null;
    saveAlphabet();
    render();
  }

  function resetCurrentLetter() {
    letters[currentLetter] = createDefaultLetter(currentLetter);
    drag = null;
    selected = null;
    saveAlphabet();
    render();
  }

  function resetAllLetters() {
    if (!window.confirm("Reset all letters to the selected font?")) return;
    for (const letter of LETTERS) letters[letter] = createDefaultLetter(letter);
    drag = null;
    selected = null;
    saveAlphabet();
    render();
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

  function createPosterPdf(jpegBytes, imageWidth, imageHeight) {
    const pageWidth = 1296;
    const pageHeight = 1728;
    const gridSize = 1152;
    const gridX = (pageWidth - gridSize) / 2;
    const gridY = (pageHeight - gridSize) / 2;
    const encoder = new TextEncoder();
    const footer = "Jingjin Shi & Remington Kim, 4.053 Fall 2026";
    const contentBytes = encoder.encode(
      `q\n${gridSize} 0 0 ${gridSize} ${gridX} ${gridY} cm\n/Im0 Do\nQ\n` +
      `BT\n/F1 8 Tf\n36 28 Td\n(${footer}) Tj\n` +
      `0 -12 Td\n(${PDF_DESCRIPTION}) Tj\nET\n`
    );
    const objects = [
      encoder.encode("1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n"),
      encoder.encode("2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n"),
      encoder.encode(`3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /XObject << /Im0 4 0 R >> /Font << /F1 6 0 R >> >> /Contents 5 0 R >>\nendobj\n`),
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
      encoder.encode("6 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n"),
      encoder.encode(`7 0 obj\n<< /Title (StrumType) /Subject (${PDF_DESCRIPTION}) >>\nendobj\n`),
    ];

    const header = encoder.encode("%PDF-1.4\n");
    let cursor = header.length;
    const offsets = [0];
    for (const object of objects) {
      offsets.push(cursor);
      cursor += object.length;
    }
    const xrefOffset = cursor;
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${
      offsets.slice(1).map((offset) => `${offset.toString().padStart(10, "0")} 00000 n \n`).join("")
    }trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
    return new Blob([header, ...objects, encoder.encode(xref)], { type: "application/pdf" });
  }

  async function exportPoster() {
    exportButton.disabled = true;
    const originalLabel = exportButton.textContent;
    exportButton.textContent = "Preparing…";
    try {
      const side = 2400;
      const posterCanvas = document.createElement("canvas");
      posterCanvas.width = side;
      posterCanvas.height = side;
      const posterContext = posterCanvas.getContext("2d");
      posterContext.fillStyle = "#fff";
      posterContext.fillRect(0, 0, side, side);
      if (activeTab === "typing") {
        drawTypedText(posterContext, side, side, false);
      } else {
        drawAlphabetGrid(posterContext, side, side);
      }

      const dataUrl = posterCanvas.toDataURL("image/jpeg", 0.98);
      const jpegBytes = Uint8Array.from(
        atob(dataUrl.split(",")[1]),
        (character) => character.charCodeAt(0)
      );
      const pdf = createPosterPdf(jpegBytes, side, side);
      const downloadUrl = URL.createObjectURL(pdf);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = activeTab === "typing"
        ? "strumtype-typing-18x24.pdf"
        : "strumtype-18x24-poster.pdf";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
    } catch (error) {
      saveStatus.textContent = error instanceof Error
        ? `PDF export failed: ${error.message}`
        : "PDF export failed.";
    } finally {
      exportButton.textContent = originalLabel;
      exportButton.disabled = false;
      focusTypingInput();
    }
  }

  function appendRectangle(path, left, bottom, right, top) {
    path.moveTo(left, top);
    path.lineTo(right, top);
    path.lineTo(right, bottom);
    path.lineTo(left, bottom);
    path.close();
  }

  function createNotdefGlyph(openType) {
    const path = new openType.Path();
    appendRectangle(path, 80, 60, 520, 80);
    appendRectangle(path, 80, 720, 520, 740);
    appendRectangle(path, 80, 80, 120, 720);
    appendRectangle(path, 480, 80, 520, 720);
    appendRectangle(path, 180, 170, 230, 610);
    appendRectangle(path, 370, 170, 420, 610);
    return new openType.Glyph({
      name: ".notdef",
      advanceWidth: 600,
      path,
    });
  }

  function createEditedGlyph(openType, letter, profiles, includeLines) {
    const path = new openType.Path();
    const lineMetrics = alphabetLineMetrics(1000);
    const firstX = lineMetrics.gap / 2;

    profiles.forEach((profile, lineIndex) => {
      const x = firstX + lineMetrics.gap * lineIndex;
      const points = profile.map(({ t, p }) => ({
        x,
        y: 800 - t * 1000,
        width: includeLines || p > 0.02
          ? lineMetrics.minWidth + p * (lineMetrics.maxWidth - lineMetrics.minWidth)
          : 0,
      }));
      let pointIndex = 0;
      while (pointIndex < points.length) {
        while (pointIndex < points.length && points[pointIndex].width === 0) {
          pointIndex += 1;
        }
        if (pointIndex === points.length) break;

        const runStart = pointIndex;
        while (pointIndex < points.length && points[pointIndex].width > 0) {
          pointIndex += 1;
        }
        const runEnd = pointIndex - 1;
        const outlinePoints = [
          ...(runStart > 0 ? [points[runStart - 1]] : []),
          ...points.slice(runStart, runEnd + 1),
          ...(runEnd + 1 < points.length ? [points[runEnd + 1]] : []),
        ];
        path.moveTo(outlinePoints[0].x - outlinePoints[0].width / 2, outlinePoints[0].y);
        for (const point of outlinePoints) path.lineTo(point.x - point.width / 2, point.y);
        for (const point of [...outlinePoints].reverse()) {
          path.lineTo(point.x + point.width / 2, point.y);
        }
        path.close();
      }
    });

    return new openType.Glyph({
      name: letter,
      unicode: letter.charCodeAt(0),
      advanceWidth: 1000,
      path,
    });
  }

  function createRasterizedGlyph(openType, codepoint, sourceContext, sourceCanvas, fontFamily) {
    const character = String.fromCodePoint(codepoint);
    const fontSize = 180;
    const originX = 20;
    const baseline = 202;
    sourceContext.clearRect(0, 0, sourceCanvas.width, sourceCanvas.height);
    sourceContext.font = `400 ${fontSize}px ${fontFamily}`;
    sourceContext.textAlign = "left";
    sourceContext.textBaseline = "alphabetic";
    const metrics = sourceContext.measureText(character);
    sourceContext.fillText(character, originX, baseline);

    const pixels = sourceContext.getImageData(0, 0, sourceCanvas.width, sourceCanvas.height).data;
    const path = new openType.Path();
    const scale = 1000 / fontSize;
    const width = sourceCanvas.width;
    const height = sourceCanvas.height;
    const filled = new Uint8Array(width * height);
    for (let index = 0; index < filled.length; index += 1) {
      filled[index] = pixels[index * 4 + 3] >= 80 ? 1 : 0;
    }

    const edges = [];
    const outgoing = new Map();
    const addEdge = (startX, startY, endX, endY, direction) => {
      const edge = { startX, startY, endX, endY, direction, used: false };
      edges.push(edge);
      const key = startY * (width + 1) + startX;
      const startEdges = outgoing.get(key) || [];
      startEdges.push(edge);
      outgoing.set(key, startEdges);
    };

    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const index = y * width + x;
        if (!filled[index]) continue;
        if (y === 0 || !filled[index - width]) addEdge(x, y, x + 1, y, 0);
        if (x === width - 1 || !filled[index + 1]) addEdge(x + 1, y, x + 1, y + 1, 1);
        if (y === height - 1 || !filled[index + width]) addEdge(x + 1, y + 1, x, y + 1, 2);
        if (x === 0 || !filled[index - 1]) addEdge(x, y + 1, x, y, 3);
      }
    }

    // Right turns keep diagonal-touching raster regions as separate contours.
    const turnPriority = [1, 0, 3, 2];
    for (const firstEdge of edges) {
      if (firstEdge.used) continue;
      const contour = [];
      let edge = firstEdge;
      let closed = false;
      while (edge && !edge.used) {
        edge.used = true;
        contour.push(edge);
        if (edge.endX === firstEdge.startX && edge.endY === firstEdge.startY) {
          closed = true;
          break;
        }

        const key = edge.endY * (width + 1) + edge.endX;
        const candidates = outgoing.get(key) || [];
        let nextEdge = null;
        let bestPriority = Infinity;
        for (const candidate of candidates) {
          if (candidate.used) continue;
          const turn = (candidate.direction - edge.direction + 4) % 4;
          const priority = turnPriority[turn];
          if (priority < bestPriority) {
            nextEdge = candidate;
            bestPriority = priority;
          }
        }
        edge = nextEdge;
      }

      if (!closed) throw new Error(`Could not trace the ${character} glyph outline.`);
      if (contour.length < 3) continue;
      const points = contour.map(({ startX, startY }) => ({ x: startX, y: startY }));
      const corners = points.filter((point, index) => {
        const previous = points[(index + points.length - 1) % points.length];
        const next = points[(index + 1) % points.length];
        return (point.x - previous.x) * (next.y - point.y) !==
          (point.y - previous.y) * (next.x - point.x);
      });
      if (corners.length < 3) throw new Error(`Could not simplify the ${character} glyph outline.`);
      path.moveTo((corners[0].x - originX) * scale, (baseline - corners[0].y) * scale);
      for (const corner of corners.slice(1)) {
        path.lineTo((corner.x - originX) * scale, (baseline - corner.y) * scale);
      }
      path.close();
    }

    return new openType.Glyph({
      name: `uni${codepoint.toString(16).toUpperCase().padStart(4, "0")}`,
      unicode: codepoint,
      advanceWidth: Math.max(1, metrics.width * scale),
      path,
    });
  }

  async function createOpenTypeFont() {
    if (!window.opentype?.Font || !window.opentype?.Glyph || !window.opentype?.Path) {
      throw new Error("The font export library did not load.");
    }
    const openType = window.opentype;
    const fontChoice = FONT_CHOICES.find((choice) => choice.family === fontSelect.value);
    if (!fontChoice) throw new Error("The selected font is not available for export.");
    const includeLines = showLines;
    const profiles = Object.fromEntries(LETTERS.map((letter) => [
      letter,
      effectiveLines(letters[letter]),
    ]));
    const sourceCanvas = document.createElement("canvas");
    sourceCanvas.width = 256;
    sourceCanvas.height = 256;
    const sourceContext = sourceCanvas.getContext("2d", { willReadFrequently: true });
    if (!sourceContext) throw new Error("The browser could not create a font-rendering canvas.");

    const glyphs = [createNotdefGlyph(openType)];
    for (const letter of LETTERS) {
      glyphs.push(createEditedGlyph(openType, letter, profiles[letter], includeLines));
      glyphs.push(createEditedGlyph(openType, letter.toLowerCase(), profiles[letter], includeLines));
    }

    const fallbackCodepoints = [
      ...Array.from({ length: 0x7f - 0x20 }, (_, index) => 0x20 + index),
      ...Array.from({ length: 0x100 - 0xa0 }, (_, index) => 0xa0 + index),
    ].filter((codepoint) =>
      (codepoint < 0x41 || codepoint > 0x5a) &&
      (codepoint < 0x61 || codepoint > 0x7a)
    );
    for (const [index, codepoint] of fallbackCodepoints.entries()) {
      glyphs.push(createRasterizedGlyph(
        openType,
        codepoint,
        sourceContext,
        sourceCanvas,
        fontChoice.family
      ));
      if ((index + 1) % 64 === 0) {
        exportFontButton.textContent = `Preparing… ${index + 1}/${fallbackCodepoints.length}`;
        await new Promise((resolve) => window.setTimeout(resolve, 0));
      }
    }

    const familyName = `StrumType ${fontChoice.name}`;
    const font = new openType.Font({
      familyName,
      styleName: "Regular",
      unitsPerEm: 1000,
      ascender: 800,
      descender: -200,
      glyphs,
    });
    const fontData = font.toArrayBuffer();
    const parsedFont = openType.parse(fontData);
    for (const character of ["A", "Z", "a", "z", "0", "?", "é"]) {
      if (parsedFont.charToGlyph(character).index === 0) {
        throw new Error(`The exported font is missing the ${character} glyph.`);
      }
    }
    return {
      data: fontData,
      fileName: fontChoice.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
    };
  }

  async function exportOpenTypeFont() {
    exportFontButton.disabled = true;
    const originalLabel = exportFontButton.textContent;
    exportFontButton.textContent = "Preparing…";
    try {
      await new Promise((resolve) => window.setTimeout(resolve, 0));
      const { data: fontData, fileName } = await createOpenTypeFont();
      const fontBlob = new Blob([fontData], { type: "font/otf" });
      const downloadUrl = URL.createObjectURL(fontBlob);
      const link = document.createElement("a");
      link.href = downloadUrl;
      link.download = `strumtype-${fileName}.otf`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      saveStatus.textContent = "OTF font exported.";
    } catch (error) {
      saveStatus.textContent = error instanceof Error
        ? `OTF export failed: ${error.message}`
        : "OTF export failed.";
    } finally {
      exportFontButton.textContent = originalLabel;
      exportFontButton.disabled = false;
      focusTypingInput();
    }
  }

  function moveLetterBy(offset) {
    const index = LETTERS.indexOf(currentLetter);
    const nextIndex = (index + offset + LETTERS.length) % LETTERS.length;
    selectLetter(LETTERS[nextIndex]);
  }

  readSavedAlphabet();
  letterDescription.textContent = `${fontSelect.selectedOptions[0].text} · ${LINE_COUNT} vertical lines`;
  saveAlphabet();
  showAlphabetGrid();
  updatePlaybackButtons();

  const updateSpeedLabel = (input, output) => {
    output.textContent = `${Number(input.value)}×`;
  };
  updateSpeedLabel(letterSpeedInput, letterSpeedValue);
  updateSpeedLabel(alphabetSpeedInput, alphabetSpeedValue);
  updateSpeedLabel(typingSpeedInput, typingSpeedValue);

  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);
  canvas.addEventListener("keydown", (event) => {
    if (mode === "edit" && event.key === "ArrowRight") {
      event.preventDefault();
      moveLetterBy(1);
    } else if (mode === "edit" && event.key === "ArrowLeft") {
      event.preventDefault();
      moveLetterBy(-1);
    } else if (mode === "edit" && (event.key === "Delete" || event.key === "Backspace")) {
      removeSelectedPoint();
    }
  });
  typingInput.addEventListener("input", () => {
    const characters = Array.from(typingInput.value, (character) =>
      /^[a-z]$/.test(character) ? character.toUpperCase() : character
    )
      .filter((character) => character === " " || /^[A-Z]$/.test(character));
    typingText += characters.join("");
    typingInput.value = "";
    typingCursorVisible = true;
    updatePlaybackButtons();
    render();
  });
  typingInput.addEventListener("keydown", (event) => {
    if (event.key !== "Backspace") return;
    event.preventDefault();
    typingText = typingText.slice(0, -1);
    typingCursorVisible = true;
    updatePlaybackButtons();
    render();
  });
  canvas.tabIndex = 0;
  canvas.setAttribute("role", "application");
  removePointButton.addEventListener("click", removeSelectedPoint);
  playSoundButton.addEventListener("click", playLetterSound);
  alphabetSoundButton.addEventListener("click", playAlphabetSound);
  pauseAlphabetSoundButton.addEventListener("click", toggleAlphabetPlaybackPause);
  clearTypingTextButton.addEventListener("click", clearTypingText);
  typingSoundButton.addEventListener("click", playTypedSound);
  pauseTypingSoundButton.addEventListener("click", toggleTypingPlaybackPause);
  letterSpeedInput.addEventListener("input", () => updateSpeedLabel(letterSpeedInput, letterSpeedValue));
  alphabetSpeedInput.addEventListener("input", () => updateSpeedLabel(alphabetSpeedInput, alphabetSpeedValue));
  typingSpeedInput.addEventListener("input", () => updateSpeedLabel(typingSpeedInput, typingSpeedValue));
  resetLetterButton.addEventListener("click", resetCurrentLetter);
  resetAllButton.addEventListener("click", () => {
    resetAllLetters();
    focusTypingInput();
  });
  exportButton.addEventListener("click", exportPoster);
  exportFontButton.addEventListener("click", exportOpenTypeFont);
  alphabetTab.addEventListener("click", () => selectTab("alphabet"));
  typingTab.addEventListener("click", () => selectTab("typing"));
  fontSelect.addEventListener("change", () => {
    changeFont();
    focusTypingInput();
  });
  showLinesToggle.addEventListener("change", () => {
    showLines = showLinesToggle.checked;
    saveAlphabet();
    render();
    focusTypingInput();
  });
  backButton.addEventListener("click", showAlphabetGrid);
  window.addEventListener("resize", render);
})();
