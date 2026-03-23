let allImages = [];
let selectedSrcs = new Set();

document.addEventListener('DOMContentLoaded', async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = tab?.url || '';

  if (!tab || url.startsWith('chrome://') || url.startsWith('chrome-extension://') || url.startsWith('about:') || url.startsWith('edge://')) {
    document.getElementById('status').textContent = 'Cannot scan this page. Try a regular website.';
    updateSelectedCount();
    document.getElementById('formatFilter').addEventListener('change', applyFilters);
    document.getElementById('minWidth').addEventListener('input', applyFilters);
    document.getElementById('minHeight').addEventListener('input', applyFilters);
    document.getElementById('downloadSelected').addEventListener('click', downloadSelected);
    document.getElementById('selectAll').addEventListener('change', toggleSelectAll);
    return;
  }

  let images = [];
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: extractImages,
    });
    images = results?.[0]?.result || [];
  } catch (err) {
    document.getElementById('status').textContent = 'Cannot scan this page. Try a regular website.';
    return;
  }

  // Filter out other extensions' resources
  images = images.filter(img => !img.src.startsWith('chrome-extension://'));
  allImages = images;

  renderImages(images);
  updateSelectedCount();

  document.getElementById('formatFilter').addEventListener('change', applyFilters);
  document.getElementById('minWidth').addEventListener('input', applyFilters);
  document.getElementById('minHeight').addEventListener('input', applyFilters);
  document.getElementById('downloadSelected').addEventListener('click', downloadSelected);
  document.getElementById('selectAll').addEventListener('change', toggleSelectAll);
});

function extractImages() {
  const imgs = new Map();

  document.querySelectorAll('img').forEach(img => {
    const src = img.currentSrc || img.src;
    if (src && !src.startsWith('data:') && !imgs.has(src)) {
      imgs.set(src, {
        src,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    }
  });

  const allEls = document.querySelectorAll('*');
  allEls.forEach(el => {
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none') {
      const matches = bg.matchAll(/url\(["']?(.*?)["']?\)/g);
      for (const match of matches) {
        const src = match[1];
        if (src && !src.startsWith('data:') && !imgs.has(src)) {
          imgs.set(src, { src, width: 0, height: 0 });
        }
      }
    }
  });

  document.querySelectorAll('picture source').forEach(source => {
    const srcset = source.srcset;
    if (srcset) {
      const src = srcset.split(',')[0].trim().split(/\s+/)[0];
      if (src && !src.startsWith('data:') && !imgs.has(src)) {
        imgs.set(src, { src, width: 0, height: 0 });
      }
    }
  });

  document.querySelectorAll('video[poster]').forEach(video => {
    const src = video.poster;
    if (src && !src.startsWith('data:') && !imgs.has(src)) {
      imgs.set(src, { src, width: 0, height: 0 });
    }
  });

  return Array.from(imgs.values());
}

function getFileInfo(src) {
  try {
    const url = new URL(src);
    const path = url.pathname;
    const filename = path.split('/').pop() || 'unknown';
    const ext = filename.split('.').pop()?.toLowerCase() || '';

    const formatMap = {
      png: 'PNG', jpg: 'JPG', jpeg: 'JPG', gif: 'GIF',
      svg: 'SVG', webp: 'WebP', avif: 'AVIF', bmp: 'BMP',
      ico: 'ICO', tiff: 'TIFF', tif: 'TIFF',
    };

    return {
      filename: decodeURIComponent(filename).substring(0, 60),
      format: formatMap[ext] || ext.toUpperCase() || 'Unknown',
      ext,
    };
  } catch {
    return { filename: 'unknown', format: 'Unknown', ext: '' };
  }
}

function getFilteredImages() {
  const format = document.getElementById('formatFilter').value;
  const minW = parseInt(document.getElementById('minWidth').value) || 0;
  const minH = parseInt(document.getElementById('minHeight').value) || 0;

  return allImages.filter(img => {
    const info = getFileInfo(img.src);

    if (format !== 'all') {
      const normalized = format.toLowerCase();
      if (normalized === 'jpg') {
        if (info.ext !== 'jpg' && info.ext !== 'jpeg') return false;
      } else {
        if (info.ext !== normalized) return false;
      }
    }

    if (minW > 0 && img.width < minW) return false;
    if (minH > 0 && img.height < minH) return false;

    return true;
  });
}

function applyFilters() {
  const filtered = getFilteredImages();
  renderImages(filtered);
  updateSelectAllCheckbox(filtered);
  updateSelectedCount();
}

function toggleSelectAll(e) {
  const filtered = getFilteredImages();
  const checked = e.target.checked;

  filtered.forEach(img => {
    if (checked) {
      selectedSrcs.add(img.src);
    } else {
      selectedSrcs.delete(img.src);
    }
  });

  // Update all visible checkboxes
  document.querySelectorAll('.select-check').forEach(cb => {
    cb.checked = checked;
  });

  updateSelectedCount();
}

function updateSelectAllCheckbox(filtered) {
  if (!filtered) filtered = getFilteredImages();
  const selectAll = document.getElementById('selectAll');
  const allSelected = filtered.length > 0 && filtered.every(img => selectedSrcs.has(img.src));
  const someSelected = filtered.some(img => selectedSrcs.has(img.src));

  selectAll.checked = allSelected;
  selectAll.indeterminate = someSelected && !allSelected;
}

function updateSelectedCount() {
  const count = selectedSrcs.size;
  const label = document.getElementById('selectedCount');
  const btn = document.getElementById('downloadSelected');

  if (count === 0) {
    label.textContent = 'Select All';
    btn.textContent = 'Download Selected';
    btn.disabled = true;
  } else {
    label.textContent = `${count} selected`;
    btn.textContent = `Download Selected (${count})`;
    btn.disabled = false;
  }
}

function renderImages(images) {
  const grid = document.getElementById('imageGrid');
  const status = document.getElementById('status');

  if (images.length === 0) {
    status.textContent = allImages.length === 0
      ? 'No images found on this page.'
      : 'No images match your filters.';
    status.classList.remove('hidden');
    grid.innerHTML = '';
    return;
  }

  status.classList.add('hidden');
  grid.innerHTML = '';

  images.forEach(img => {
    const info = getFileInfo(img.src);
    const dims = (img.width && img.height)
      ? `${img.width} × ${img.height}`
      : 'Unknown';
    const isSelected = selectedSrcs.has(img.src);

    const card = document.createElement('div');
    card.className = 'image-card';
    card.innerHTML = `
      <div class="image-preview">
        <input type="checkbox" class="select-check" ${isSelected ? 'checked' : ''}>
        <img src="${escapeHtml(img.src)}" alt="" loading="lazy">
      </div>
      <div class="image-info">
        <div class="filename">File: ${escapeHtml(info.filename)}</div>
        <div class="meta">Format: ${escapeHtml(info.format)}</div>
        <div class="meta">Dimensions: ${escapeHtml(dims)}</div>
      </div>
      <div class="image-actions">
        <button class="btn btn-secondary open-tab-btn">Open in New Tab</button>
        <button class="btn btn-outline copy-url-btn">Copy URL</button>
        <button class="btn btn-primary download-btn">Download</button>
      </div>
    `;

    card.querySelector('.select-check').addEventListener('change', (e) => {
      if (e.target.checked) {
        selectedSrcs.add(img.src);
      } else {
        selectedSrcs.delete(img.src);
      }
      updateSelectAllCheckbox();
      updateSelectedCount();
    });

    card.querySelector('.open-tab-btn').addEventListener('click', () => {
      chrome.tabs.create({ url: img.src });
    });

    card.querySelector('.copy-url-btn').addEventListener('click', () => {
      navigator.clipboard.writeText(img.src).then(() => {
        showToast('URL copied to clipboard');
      });
    });

    card.querySelector('.download-btn').addEventListener('click', () => {
      downloadImage(img.src, info.filename);
    });

    grid.appendChild(card);
  });
}

function downloadImage(url, filename) {
  chrome.downloads.download({
    url,
    filename: filename || 'image',
    saveAs: false,
  });
}

function downloadSelected() {
  const filtered = getFilteredImages();
  filtered.forEach(img => {
    if (selectedSrcs.has(img.src)) {
      const info = getFileInfo(img.src);
      downloadImage(img.src, info.filename);
    }
  });
}

function showToast(message) {
  let toast = document.querySelector('.copied-toast');
  if (!toast) {
    toast = document.createElement('div');
    toast.className = 'copied-toast';
    document.body.appendChild(toast);
  }
  toast.textContent = message;
  toast.classList.add('show');
  setTimeout(() => toast.classList.remove('show'), 1500);
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}
