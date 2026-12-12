// 宣告式控制項渲染器：模式只描述「有哪些控制項」，這裡統一產生精緻的 UI，
// 並定期刷新動態內容（數值、停用狀態、清單）。避免每個面板重複寫 DOM 程式碼。

const val = (x) => (typeof x === 'function' ? x() : x);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export function el(tag, cls, html) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

function fmt(v, step) {
  const d = step >= 1 ? 0 : step >= 0.1 ? 1 : 2;
  return Number(v).toFixed(d);
}

export function renderControls(container, schema, bus) {
  container.innerHTML = '';
  const updaters = [];
  for (const item of schema) {
    const wrap = el('div', `ctl ctl-${item.type}`);
    container.appendChild(wrap);
    if (item.visible) updaters.push(() => (wrap.style.display = item.visible() ? '' : 'none'));
    switch (item.type) {
      case 'section':
        wrap.innerHTML = `<span>${esc(item.label)}</span>`;
        break;
      case 'info': {
        const p = el('p', 'ctl-info-text');
        wrap.appendChild(p);
        updaters.push(() => {
          const t = item.get();
          if (p.textContent !== t) p.textContent = t;
        });
        break;
      }
      case 'slider': {
        wrap.innerHTML = `<div class="ctl-row"><label>${esc(item.label)}</label><output></output></div><input type="range" min="${item.min}" max="${item.max}" step="${item.step}">`;
        const input = wrap.querySelector('input');
        const out = wrap.querySelector('output');
        let dragging = false;
        const show = (v) => {
          out.textContent = `${fmt(v, item.step)}${item.unit || ''}`;
          const pct = ((v - item.min) / (item.max - item.min)) * 100;
          input.style.setProperty('--pct', `${pct}%`);
        };
        input.value = item.get();
        show(item.get());
        input.addEventListener('input', () => {
          dragging = true;
          const v = parseFloat(input.value);
          item.set(v);
          show(v);
        });
        input.addEventListener('change', () => (dragging = false));
        input.addEventListener('pointerup', () => (dragging = false));
        updaters.push(() => {
          if (dragging) return;
          const v = item.get();
          if (Math.abs(parseFloat(input.value) - v) > item.step / 2) input.value = v;
          show(v);
        });
        break;
      }
      case 'select': {
        wrap.innerHTML = `<label>${esc(item.label)}</label>`;
        const seg = el('div', 'seg');
        wrap.appendChild(seg);
        const btns = item.options.map((o) => {
          const b = el('button', 'seg-btn', esc(o.label));
          b.addEventListener('click', () => {
            item.set(o.value);
            bus?.emit('sfx', 'click');
            bus?.emit('panel:refresh');
          });
          seg.appendChild(b);
          return [b, o.value];
        });
        updaters.push(() => btns.forEach(([b, v]) => b.classList.toggle('active', item.get() === v)));
        break;
      }
      case 'swatches': {
        wrap.innerHTML = `<label>${esc(item.label)}</label>`;
        const row = el('div', 'swatches');
        wrap.appendChild(row);
        const btns = item.options.map((o) => {
          const b = el('button', 'swatch');
          b.title = o.label;
          b.style.setProperty('--c', '#' + o.hex.toString(16).padStart(6, '0'));
          b.addEventListener('click', () => {
            item.set(o.value);
            bus?.emit('sfx', 'click');
          });
          row.appendChild(b);
          return [b, o.value];
        });
        updaters.push(() => btns.forEach(([b, v]) => b.classList.toggle('active', item.get() === v)));
        break;
      }
      case 'toggle': {
        wrap.innerHTML = `<label class="toggle"><span>${esc(item.label)}</span><input type="checkbox"><i></i></label>`;
        const cb = wrap.querySelector('input');
        cb.addEventListener('change', () => {
          item.set(cb.checked);
          bus?.emit('sfx', 'click');
        });
        updaters.push(() => (cb.checked = !!item.get()));
        break;
      }
      case 'buttons': {
        const row = el('div', `btn-row${item.grid ? ' grid-' + item.grid : ''}`);
        wrap.appendChild(row);
        for (const b of item.items) {
          const btn = el('button', `btn ${b.kind || ''}`);
          if (b.title) btn.title = b.title;
          btn.addEventListener('click', () => {
            if (btn.disabled) return;
            bus?.emit('sfx', 'click');
            try {
              b.onClick();
            } catch (err) {
              console.error(err);
              bus?.emit('toast', { text: '操作失敗：' + err.message, kind: 'warn' });
            }
            bus?.emit('panel:tick');
          });
          row.appendChild(btn);
          updaters.push(() => {
            const label = val(b.label);
            if (btn.textContent !== label) btn.textContent = label;
            btn.disabled = !!b.disabled?.();
            btn.classList.toggle('active', !!b.active?.());
          });
        }
        break;
      }
      case 'list': {
        if (item.label) wrap.appendChild(el('label', null, esc(item.label)));
        const ul = el('div', 'list');
        wrap.appendChild(ul);
        let sig = '';
        updaters.push(() => {
          const items = item.items();
          const s = JSON.stringify(items.map((i) => [i.label, i.sub, i.actions?.map((a) => a.label)]));
          if (s === sig) return;
          sig = s;
          ul.innerHTML = '';
          if (!items.length) ul.appendChild(el('div', 'list-empty', esc(item.empty || '（空）')));
          for (const it of items) {
            const row = el('div', 'list-item');
            if (it.color) row.style.setProperty('--c', it.color);
            row.innerHTML = `<div class="li-text"><b>${esc(it.label)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ''}</div>`;
            const acts = el('div', 'li-actions');
            for (const a of it.actions || []) {
              const b = el('button', `mini ${a.kind || ''}`, esc(a.label));
              b.addEventListener('click', () => {
                bus?.emit('sfx', 'click');
                a.onClick();
                sig = '';
                bus?.emit('panel:tick');
              });
              acts.appendChild(b);
            }
            row.appendChild(acts);
            ul.appendChild(row);
          }
        });
        break;
      }
      default:
        break;
    }
  }
  const refresh = () => {
    for (const u of updaters) {
      try {
        u();
      } catch (err) {
        console.error(err);
      }
    }
  };
  refresh();
  return { refresh };
}

export { esc };
