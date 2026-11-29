(() => {
  'use strict';

  const id = name => document.getElementById(name);
  const encoder = new TextEncoder();
  const pngName = 'hidden-file.png';
  const sourceMessage = 'online-image-encrypter:offline-html';
  const offlineHtml = document.documentElement.hasAttribute('data-offline')
    ? '<!doctype html>\n' + document.documentElement.outerHTML + '\n' : null;

  if (offlineHtml && window.parent !== window && location.hash === '#zip-source') {
    window.parent.postMessage({ type: sourceMessage, html: offlineHtml }, '*');
    return;
  }

  const cover = id('cover');
  const coverContext = cover.getContext('2d', { alpha: false });
  const detail = id('detail');
  const detailLabels = [...document.querySelectorAll('[data-detail-label]')];
  const formatNumber = new Intl.NumberFormat(undefined, { maximumFractionDigits: 1 });
  const downloadButtons = [id('download-png'), id('download-bundle')];
  const state = { file: null, revision: 0, result: null, exporting: false, coverRequest: 0, coverLoading: false,
    encoded: null, encodedRequest: 0, recovering: false };

  function report(element, message = '', error = false) {
    element.textContent = message;
    element.hidden = !message;
    element.toggleAttribute('data-error', error);
  }

  function sizeLabel(bytes) {
    if (bytes < 1024) return `${formatNumber.format(bytes)} B`;
    if (bytes < 1024 ** 2) return `${formatNumber.format(bytes / 1024)} KiB`;
    return `${formatNumber.format(bytes / 1024 ** 2)} MiB`;
  }

  function settings() {
    return { bits: detail.valueAsNumber,
      encrypted: id('encrypt').checked, passphrase: id('passphrase').value };
  }

  function updateHome() {
    const { bits, encrypted } = settings();
    const pixels = cover.width * cover.height;
    const fileName = state.file?.name ?? 'file.txt';
    const limit = ImageFileFormat.capacity(pixels, bits, fileName, encrypted);
    const amount = state.file?.size ?? 0;
    detail.setAttribute('aria-valuetext', detailLabels[bits - 1].dataset.detailLabel);
    for (const [index, label] of detailLabels.entries()) label.toggleAttribute('data-active', index + 1 === bits);
    const meter = id('capacity-meter');
    meter.max = Math.max(1, limit);
    meter.value = Math.min(meter.max, amount);
    id('capacity-value').textContent = `${sizeLabel(amount)} / ${sizeLabel(Math.max(0, limit))}`;
    const tooSmall = limit < 0;
    const tooLarge = !tooSmall && amount > limit;
    let message = tooSmall ? 'This cover is too small. Choose a larger image.' : '';
    if (state.file && (tooSmall || tooLarge)) {
      const fittingStep = detailLabels.find((label, index) =>
        index + 1 > bits && amount <= ImageFileFormat.capacity(pixels, index + 1, fileName, encrypted));
      message = fittingStep ? `Set the slider to ${fittingStep.dataset.detailLabel} to fit this file.`
        : 'Choose a larger image or a smaller file.';
    }
    report(id('capacity-note'), message, tooSmall || tooLarge);

    id('encryption-type').textContent = encrypted ? 'AES-256-GCM' : 'Off';
    id('passphrase-fields').hidden = !encrypted;
    id('unencrypted-note').hidden = encrypted;
    id('png-size').textContent = state.result ? sizeLabel(state.result.size) : '';
    for (const button of downloadButtons) {
      button.disabled = !state.file || tooSmall || tooLarge || state.exporting || state.coverLoading;
    }
  }

  function invalidateOutput() {
    state.revision++;
    state.result = null;
    report(id('export-status'));
    updateHome();
  }

  function setCoverDetails(name, showText) {
    state.coverLoading = false;
    id('cover-name').textContent = name;
    id('cover-dimensions').textContent = `${cover.width} × ${cover.height} px`;
    id('cover-text-editor').hidden = !showText;
    id('use-text').setAttribute('aria-expanded', String(showText));
    report(id('cover-status'));
    invalidateOutput();
  }

  function resetGeneratedCanvas() {
    cover.width = 1600;
    cover.height = 1000;
  }

  function drawGrid(ctx, width, height) {
    ctx.fillStyle = '#111111';
    ctx.fillRect(0, 0, width, height);
    const vignette = ctx.createRadialGradient(width / 2, height / 2, 30, width / 2, height / 2, width * .52);
    vignette.addColorStop(0, '#2a2a2a');
    vignette.addColorStop(1, '#0a0a0a');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);
    ctx.beginPath();
    ctx.strokeStyle = '#272727';
    for (let x = 40; x < width; x += 40) { ctx.moveTo(x, 0); ctx.lineTo(x, height); }
    for (let y = 40; y < height; y += 40) { ctx.moveTo(0, y); ctx.lineTo(width, y); }
    ctx.stroke();
  }

  const wireframeStyles = ['chords', 'layered', 'drafting'];
  let wireframeIndex = 3; // The default is an octagon with a full set of diagonals.

  function wireframeRing(sides, radius, angle) {
    return Array.from({ length: sides }, (_, index) => {
      const direction = angle + index * Math.PI * 2 / sides;
      return [radius * Math.cos(direction), radius * Math.sin(direction)];
    });
  }

  function wireframeEdges(ring, firstStep, lastStep = firstStep) {
    const edges = [];
    for (let step = firstStep; step <= lastStep; step++) {
      const count = step * 2 === ring.length ? step : ring.length;
      for (let index = 0; index < count; index++) {
        edges.push([ring[index], ring[(index + step) % ring.length]]);
      }
    }
    return edges;
  }

  function strokeWireframe(ctx, edges, weight, colour, dash = []) {
    ctx.beginPath();
    ctx.lineWidth = weight;
    ctx.strokeStyle = colour;
    ctx.setLineDash(dash);
    for (const [from, to] of edges) {
      ctx.moveTo(...from);
      ctx.lineTo(...to);
    }
    ctx.stroke();
  }

  function drawShapes(randomize = false) {
    const sideCountOptions = 6;
    const designCount = sideCountOptions * wireframeStyles.length;
    if (randomize) {
      const next = Math.floor(Math.random() * (designCount - 1));
      wireframeIndex = next >= wireframeIndex ? next + 1 : next;
    }
    const design = wireframeStyles[Math.floor(wireframeIndex / sideCountOptions)];
    const sides = 5 + wireframeIndex % sideCountOptions;
    const flatTop = randomize && sides % 2 === 0 && Math.random() < .3;
    const angle = -Math.PI / 2 + (flatTop ? Math.PI / sides : 0);
    const longestStep = Math.floor(sides / 2);

    resetGeneratedCanvas();
    const { width, height } = cover;
    const ctx = coverContext;
    const size = Math.min(width, height);
    const unit = size / 500;
    const radiusVariation = randomize ? (Math.random() - .5) * .026 : 0;
    const radius = size * ((design === 'drafting' ? .43 : .45) + radiusVariation);
    const outer = wireframeRing(sides, radius, angle);
    const xs = outer.map(([x]) => x);
    const ys = outer.map(([, y]) => y);
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    ctx.translate((width - Math.min(...xs) - Math.max(...xs)) / 2,
      (height - Math.min(...ys) - Math.max(...ys)) / 2);
    ctx.lineCap = 'round';

    if (design === 'chords') {
      strokeWireframe(ctx, wireframeEdges(outer, 2, longestStep), 1.55 * unit, '#9f9f9f');
    } else {
      const innerVariation = randomize ? (Math.random() - .5) * .09 : 0;
      const innerRatio = (design === 'layered' ? .5 : .57) + innerVariation;
      const inner = wireframeRing(sides, radius * innerRatio, angle);
      const spokes = outer.map((point, index) => [point, inner[index]]);
      if (design === 'layered') {
        const starStep = sides < 8 ? 2 : 3;
        const fineEdges = wireframeEdges(inner, 1).concat(spokes);
        if (longestStep !== starStep) fineEdges.push(...wireframeEdges(outer, longestStep));
        strokeWireframe(ctx, fineEdges, 1.35 * unit, '#919191');
        strokeWireframe(ctx, wireframeEdges(outer, starStep), 2.65 * unit, '#b5b5b5');
      } else {
        strokeWireframe(ctx, wireframeEdges(outer, longestStep).concat(spokes),
          .85 * unit, '#626262', [2.4 * unit, 2.6 * unit]);
        const braces = outer.flatMap((point, index) => [
          [point, inner[(index + 1) % sides]], [point, inner[(index + sides - 1) % sides]]
        ]);
        strokeWireframe(ctx, wireframeEdges(inner, 1).concat(braces), 1.15 * unit, '#a1a1a1');
        ctx.fillStyle = '#d2d2d2';
        for (const [x, y] of inner) {
          ctx.beginPath();
          ctx.arc(x, y, 1.65 * unit, 0, 2 * Math.PI);
          ctx.fill();
        }
      }
    }

    const borderWeight = design === 'drafting' ? 1.65 : 3.25;
    strokeWireframe(ctx, wireframeEdges(outer, 1), borderWeight * unit, '#bcbcbc');
    ctx.restore();
    setCoverDetails(sides + '-sided wireframe', false);
  }

  function drawTextCover() {
    resetGeneratedCanvas();
    const ctx = coverContext;
    const { width, height } = cover;
    drawGrid(ctx, width, height);
    ctx.fillStyle = '#eeeeee';
    const fontFamily = getComputedStyle(cover).fontFamily;
    ctx.font = `700 80px ${fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lineWidth = width * .8;
    const lines = [];
    for (const paragraph of id('cover-text').value.split('\n')) {
      let line = '';
      for (const word of paragraph.split(/\s+/)) {
        const candidate = line ? `${line} ${word}` : word;
        if (line && ctx.measureText(candidate).width > lineWidth) {
          lines.push(line);
          line = word;
        } else {
          line = candidate;
        }
      }
      lines.push(line);
    }
    const lineHeight = Math.min(100, height * .8 / lines.length);
    if (lineHeight < 100) ctx.font = `700 ${lineHeight * .8}px ${fontFamily}`;
    lines.forEach((line, index) => ctx.fillText(line, width / 2,
      height / 2 + (index - (lines.length - 1) / 2) * lineHeight, lineWidth));
    setCoverDetails('Text cover', true);
  }

  function checkDimensions(width, height) {
    if (!width || !height) throw new Error('This image has invalid dimensions.');
    if (width > 8192 || height > 8192 || width * height > 16_000_000) {
      throw new Error('Choose an image no larger than 16 megapixels and 8192 pixels on either side.');
    }
  }

  async function openImage(file) {
    const url = URL.createObjectURL(file);
    const image = new Image();
    try {
      image.src = url;
      try {
        await image.decode();
      } catch {
        throw new Error('This image could not be opened.');
      }
      checkDimensions(image.naturalWidth, image.naturalHeight);
      return image;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function paintImage(canvas, context, image) {
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    context.fillStyle = '#111111';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0);
  }

  function chosenFile(input) {
    const file = input.files[0];
    input.value = '';
    return file;
  }

  async function selectCover(event) {
    const file = chosenFile(event.target);
    if (!file) return;
    const request = ++state.coverRequest;
    state.coverLoading = true;
    report(id('cover-status'), 'Opening image…');
    invalidateOutput();
    try {
      const image = await openImage(file);
      if (request !== state.coverRequest) return;
      paintImage(cover, coverContext, image);
      setCoverDetails(file.name, false);
    } catch (error) {
      if (request === state.coverRequest) {
        state.coverLoading = false;
        report(id('cover-status'), error.message, true);
        updateHome();
      }
    }
  }

  function selectPayload(event) {
    const file = chosenFile(event.target);
    if (!file) return;
    state.file = file;
    id('payload-name').textContent = file.name;
    id('payload-size').textContent = sizeLabel(file.size);
    invalidateOutput();
  }

  function pngFromCanvas(canvas) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('The browser could not create the PNG.')), 'image/png');
    });
  }

  async function makePng() {
    const { file, revision } = state;
    const options = settings();
    const passphraseInput = id('passphrase');
    const minimumLength = passphraseInput.minLength;
    if (options.encrypted && Array.from(options.passphrase).length < minimumLength) {
      passphraseInput.focus();
      throw new Error(`Use a passphrase with at least ${minimumLength} characters.`);
    }
    const canvas = document.createElement('canvas');
    canvas.width = cover.width;
    canvas.height = cover.height;
    const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
    try {
      context.drawImage(cover, 0, 0);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
      const data = new Uint8Array(await file.arrayBuffer());
      await ImageFileFormat.embed(pixels.data, { ...options, name: file.name, data });
      context.putImageData(pixels, 0, 0);
      const png = await pngFromCanvas(canvas);
      if (revision !== state.revision) throw new Error('Settings changed. Download again to use the new settings.');
      return png;
    } finally {
      canvas.width = 1;
      canvas.height = 1;
    }
  }

  async function loadOfflineHtml() {
    if (offlineHtml) return offlineHtml;

    // The sandboxed page can return its markup even when the release is opened from disk.
    return new Promise((resolve, reject) => {
      const frame = document.createElement('iframe');
      frame.hidden = true;
      frame.sandbox.add('allow-scripts');
      frame.src = 'InlineSource/index.html#zip-source';
      const timeout = setTimeout(() => {
        cleanUp();
        reject(new Error('Could not load the offline HTML for the ZIP. Keep the InlineSource folder beside the main index.html.'));
      }, 8000);

      function cleanUp() {
        clearTimeout(timeout);
        window.removeEventListener('message', receiveSource);
        frame.remove();
      }

      function receiveSource(event) {
        if (event.source !== frame.contentWindow || event.origin !== 'null' ||
            event.data?.type !== sourceMessage || typeof event.data.html !== 'string') return;
        cleanUp();
        resolve(event.data.html);
      }

      window.addEventListener('message', receiveSource);
      document.body.append(frame);
    });
  }

  function download(blob, name) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }

  async function exportFile(withSource) {
    const status = id('export-status');
    const revision = state.revision;
    if (state.exporting || state.coverLoading || !state.file) return;
    state.exporting = true;
    report(status, withSource ? 'Preparing offline ZIP…' : 'Preparing PNG…');
    updateHome();
    try {
      const png = state.result ??= await makePng();
      if (withSource) {
        const html = await loadOfflineHtml();
        const image = new Uint8Array(await png.arrayBuffer());
        if (revision !== state.revision) throw new Error('Settings changed. Download again to use the new settings.');
        const files = new Map([['index.html', encoder.encode(html)], [pngName, image]]);
        download(createSiteZip(files), 'image-encrypter-local.zip');
        report(status, 'ZIP ready. Open index.html to use the app offline.');
        bootstrap.Toast.getOrCreateInstance(id('zip-notice')).show();
      } else {
        download(png, pngName);
        report(status, 'PNG ready. Keep it unchanged for recovery.');
      }
    } catch (error) {
      report(status, error.message, true);
    } finally {
      state.exporting = false;
      updateHome();
    }
  }

  async function checkPng(file) {
    const header = new Uint8Array(await file.slice(0, 24).arrayBuffer());
    const signature = [137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82];
    if (header.length < 24 || !signature.every((byte, index) => header[index] === byte)) {
      throw new Error('Choose an exported PNG image.');
    }
    const view = new DataView(header.buffer);
    checkDimensions(view.getUint32(16), view.getUint32(20));
  }

  function updateExtract() {
    id('extract-passphrase-fields').hidden = !state.encoded?.encrypted;
    id('extract-type').textContent = state.encoded ? (state.encoded.encrypted ? 'AES-256-GCM' : 'Unencrypted') : '';
    id('recover-file').disabled = !state.encoded || state.recovering;
  }

  async function selectEncoded(event) {
    const file = chosenFile(event.target);
    if (!file) return;
    const request = ++state.encodedRequest;
    state.encoded = null;
    id('extract-name').textContent = file.name;
    id('extract-passphrase').value = '';
    updateExtract();
    report(id('extract-status'), 'Reading PNG…');
    try {
      await checkPng(file);
      const image = await openImage(file);
      if (request !== state.encodedRequest) return;
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
      let pixels;
      try {
        paintImage(canvas, context, image);
        pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      } finally {
        canvas.width = 1;
        canvas.height = 1;
      }
      const { encrypted } = ImageFileFormat.inspect(pixels);
      state.encoded = { pixels, encrypted };
      report(id('extract-status'), encrypted ? 'File detected. Enter its passphrase.' : 'File detected and ready to recover.');
    } catch (error) {
      if (request === state.encodedRequest) report(id('extract-status'), error.message, true);
    } finally {
      if (request === state.encodedRequest) updateExtract();
    }
  }

  function downloadName(name) {
    const safe = name.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069<>:"/\\|?*]/g, '_').replace(/[. ]+$/g, '');
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(safe)) return `_${safe}`;
    return safe || 'recovered-file';
  }

  async function recover() {
    if (!state.encoded || state.recovering) return;
    const request = state.encodedRequest;
    state.recovering = true;
    updateExtract();
    report(id('extract-status'), 'Recovering file…');
    try {
      const file = await ImageFileFormat.extract(state.encoded.pixels, id('extract-passphrase').value);
      if (request !== state.encodedRequest) return;
      download(new Blob([file.data], { type: 'application/octet-stream' }), downloadName(file.name));
      report(id('extract-status'), `Recovered ${file.name}.`);
    } catch (error) {
      if (request === state.encodedRequest) report(id('extract-status'), error.message, true);
    } finally {
      state.recovering = false;
      updateExtract();
    }
  }

  function showPage(focusHeading = false) {
    const views = [...document.querySelectorAll('[data-view]')];
    const active = views.find(view => `#${view.id}` === location.hash) ?? id('home');
    for (const view of views) view.hidden = view !== active;
    for (const link of document.querySelectorAll('[data-page]')) {
      if (link.dataset.page === active.id) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (focusHeading) {
      window.scrollTo(0, 0);
      if (!id('site-menu').classList.contains('show')) active.querySelector('h1').focus({ preventScroll: true });
    }
  }

  for (const [button, input] of [['choose-cover', 'cover-input'], ['choose-payload', 'payload-input'], ['choose-encoded', 'encoded-input']]) {
    id(button).addEventListener('click', () => id(input).click());
  }
  id('cover-input').addEventListener('change', selectCover);
  id('payload-input').addEventListener('change', selectPayload);
  id('encoded-input').addEventListener('change', selectEncoded);
  id('generate-cover').addEventListener('click', () => {
    state.coverRequest++;
    drawShapes(true);
  });
  id('use-text').addEventListener('click', () => {
    state.coverRequest++;
    drawTextCover();
    id('cover-text').focus();
  });
  id('cover-text').addEventListener('input', () => {
    state.coverRequest++;
    drawTextCover();
  });
  id('encrypt').addEventListener('change', invalidateOutput);
  id('passphrase').addEventListener('input', invalidateOutput);
  detail.addEventListener('input', invalidateOutput);
  id('download-png').addEventListener('click', () => exportFile(false));
  id('download-bundle').addEventListener('click', () => exportFile(true));
  id('show-download-info').addEventListener('click', () => id('download-info').showModal());
  id('recover-file').addEventListener('click', recover);
  id('extract-passphrase').addEventListener('keydown', event => { if (event.key === 'Enter') recover(); });
  window.addEventListener('hashchange', () => showPage(true));
  const menuButton = document.querySelector('.menu-button');
  const menu = id('site-menu');
  menu.addEventListener('show.bs.offcanvas', () => menuButton.setAttribute('aria-expanded', 'true'));
  menu.addEventListener('hidden.bs.offcanvas', () => menuButton.setAttribute('aria-expanded', 'false'));
  menu.addEventListener('click', event => {
    if (event.target.closest('a[href]')) bootstrap.Offcanvas.getInstance(menu)?.hide();
  });

  drawShapes();
  showPage();
})();
