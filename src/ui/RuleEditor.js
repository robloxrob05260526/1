import { CONDITIONS, EFFECTS, RULE_TEMPLATES, describeRule } from '../systems/RuleSystem.js';
import { el, esc } from './Controls.js';

// 自訂規則編輯器：條件（最多兩個，AND）→ 效果（含參數），
// 管理生效中的規則、套用範本、儲存／載入規則組合。
export class RuleEditor {
  constructor(root, game) {
    this.root = root;
    this.game = game;
    this.draft = { conds: [{ type: 'color', value: 'blue' }], effect: { type: 'float' } };
    root.innerHTML = `
      <div class="modal-card wide rule-card">
        <header class="modal-head"><div><h2>自訂規則編輯器</h2><p>組合「條件 → 效果」改寫世界運作方式。多條規則會同時生效並互相疊加。</p></div><button class="icon-btn close" title="關閉">✕</button></header>
        <div class="rule-grid">
          <section class="rule-col">
            <h3>建立新規則</h3>
            <div class="rule-builder"></div>
            <div class="rule-preview"></div>
            <div class="btn-row"><button class="btn primary add-rule">新增規則</button></div>
            <h3>快速範本</h3>
            <div class="templates"></div>
          </section>
          <section class="rule-col">
            <h3>生效中的規則 <small class="rule-count"></small></h3>
            <div class="list active-rules"></div>
            <div class="btn-row"><button class="btn danger clear-rules">清除全部規則</button></div>
            <h3>規則組合</h3>
            <div class="preset-save"><input type="text" maxlength="16" placeholder="組合名稱，例如：漂浮彈跳世界"><button class="btn save-preset">儲存目前組合</button></div>
            <div class="list presets"></div>
          </section>
        </div>
      </div>`;
    root.querySelector('.close').addEventListener('click', () => game.ui.closeRuleEditor());
    root.querySelector('.add-rule').addEventListener('click', () => {
      const r = game.rules.add(this.draft);
      if (r) game.bus.emit('toast', { text: `規則已生效：${r.name}`, kind: 'good' });
    });
    root.querySelector('.clear-rules').addEventListener('click', () => game.rules.clear());
    root.querySelector('.save-preset').addEventListener('click', () => {
      const input = root.querySelector('.preset-save input');
      const name = input.value.trim() || `組合 ${game.rules.presets.length + 1}`;
      if (game.rules.savePreset(name)) {
        input.value = '';
        game.bus.emit('toast', { text: `已儲存規則組合「${name}」`, kind: 'good' });
      }
    });
    const tpl = root.querySelector('.templates');
    for (const t of RULE_TEMPLATES) {
      const b = el('button', 'chip', esc(t.name));
      b.addEventListener('click', () => {
        if (t.conds.some((c) => c.type === 'selected') && !game.manip.selection.length) {
          game.bus.emit('toast', { text: '此範本需要先選取物體（規則模式下左鍵點選）', kind: 'warn' });
          return;
        }
        game.rules.add({ ...t, name: t.name });
      });
      tpl.appendChild(b);
    }
    game.bus.on('rules:changed', () => this.renderRules());
    game.bus.on('presets:changed', () => this.renderPresets());
    game.bus.on('world:built', () => this.renderRules());
    this.renderBuilder();
    this.renderRules();
    this.renderPresets();
  }

  valueControl(def, current, onChange) {
    if (def.options) {
      const s = el('select', 'sel');
      for (const o of def.options) {
        const opt = el('option', null, esc(o.label));
        opt.value = o.value;
        if (o.value === current) opt.selected = true;
        s.appendChild(opt);
      }
      s.addEventListener('change', () => onChange(s.value));
      return s;
    }
    if (def.number) {
      const w = el('div', 'num');
      w.innerHTML = `<input type="range" min="${def.number.min}" max="${def.number.max}" step="${def.number.step}" value="${current}"><output>${current}</output>`;
      const i = w.querySelector('input');
      i.addEventListener('input', () => {
        w.querySelector('output').textContent = i.value;
        onChange(parseFloat(i.value));
      });
      return w;
    }
    return el('span', 'muted', '（無參數）');
  }

  defaultValue(def) {
    if (def.options) return def.options[0].value;
    if (def.number) return def.number.def;
    return undefined;
  }

  renderBuilder() {
    const b = this.root.querySelector('.rule-builder');
    b.innerHTML = '';
    this.draft.conds.forEach((c, idx) => {
      const row = el('div', 'rb-row');
      row.appendChild(el('span', 'rb-tag', idx === 0 ? '當' : '且'));
      const s = el('select', 'sel');
      for (const [k, d] of Object.entries(CONDITIONS)) {
        const o = el('option', null, esc(d.label));
        o.value = k;
        if (k === c.type) o.selected = true;
        s.appendChild(o);
      }
      s.addEventListener('change', () => {
        c.type = s.value;
        c.value = this.defaultValue(CONDITIONS[c.type]);
        this.renderBuilder();
      });
      row.appendChild(s);
      row.appendChild(
        this.valueControl(CONDITIONS[c.type], c.value, (v) => {
          c.value = v;
          this.renderPreview();
        })
      );
      if (idx > 0) {
        const rm = el('button', 'mini danger', '移除');
        rm.addEventListener('click', () => {
          this.draft.conds.splice(idx, 1);
          this.renderBuilder();
        });
        row.appendChild(rm);
      }
      b.appendChild(row);
    });
    if (this.draft.conds.length < 2) {
      const add = el('button', 'mini', '＋ 加入第二個條件');
      add.addEventListener('click', () => {
        this.draft.conds.push({ type: 'material', value: 'wood' });
        this.renderBuilder();
      });
      b.appendChild(add);
    }
    const row = el('div', 'rb-row effect');
    row.appendChild(el('span', 'rb-tag', '則'));
    const s = el('select', 'sel');
    for (const [k, d] of Object.entries(EFFECTS)) {
      const o = el('option', null, esc(d.label));
      o.value = k;
      if (k === this.draft.effect.type) o.selected = true;
      s.appendChild(o);
    }
    s.addEventListener('change', () => {
      this.draft.effect = { type: s.value, value: this.defaultValue(EFFECTS[s.value]) };
      this.renderBuilder();
    });
    row.appendChild(s);
    row.appendChild(
      this.valueControl(EFFECTS[this.draft.effect.type], this.draft.effect.value, (v) => {
        this.draft.effect.value = v;
        this.renderPreview();
      })
    );
    b.appendChild(row);
    this.renderPreview();
  }

  renderPreview() {
    const p = this.root.querySelector('.rule-preview');
    const d = JSON.parse(JSON.stringify(this.draft));
    const sel = d.conds.find((c) => c.type === 'selected');
    if (sel) sel.value = this.game.manip.selection.map((e) => e.id);
    // 即時預覽：計算目前世界中有多少物體符合條件
    const ctx = { playerPos: this.game.player.mesh.position, zonesOf: (e) => this.game.zones.zonesAt(e.mesh.position) };
    let n = 0;
    for (const e of this.game.objects.entities) {
      if (e.flags.ruleImmune || !e.isDynamic) continue;
      if (d.conds.every((c) => CONDITIONS[c.type].test(e, c.value, ctx))) n++;
    }
    p.innerHTML = `<b>${esc(describeRule(d))}</b><small>目前世界中符合條件的物體：${n} 個</small>`;
  }

  renderRules() {
    const list = this.root.querySelector('.active-rules');
    const rules = this.game.rules.rules;
    this.root.querySelector('.rule-count').textContent = `${rules.length} 條`;
    list.innerHTML = '';
    if (!rules.length) list.appendChild(el('div', 'list-empty', '尚未建立規則。從左側組合條件與效果，或點選快速範本。'));
    for (const r of rules) {
      const row = el('div', `list-item${r.enabled ? '' : ' off'}${r.temp ? ' glitch' : ''}`);
      row.innerHTML = `<div class="li-text"><b>${esc(r.name || describeRule(r))}</b><small>${esc(describeRule(r))}・影響 ${this.game.rules.matchCounts.get(r.id) || 0} 個物體</small></div>`;
      const acts = el('div', 'li-actions');
      if (!r.temp) {
        const t = el('button', 'mini', r.enabled ? '停用' : '啟用');
        t.addEventListener('click', () => this.game.rules.toggle(r.id));
        const d = el('button', 'mini danger', '刪除');
        d.addEventListener('click', () => this.game.rules.remove(r.id));
        acts.append(t, d);
      }
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  renderPresets() {
    const list = this.root.querySelector('.presets');
    const presets = this.game.rules.presets;
    list.innerHTML = '';
    if (!presets.length) list.appendChild(el('div', 'list-empty', '尚未儲存任何規則組合'));
    for (const p of presets) {
      const row = el('div', 'list-item');
      row.innerHTML = `<div class="li-text"><b>${esc(p.name)}</b><small>${p.rules.length} 條規則</small></div>`;
      const acts = el('div', 'li-actions');
      const load = el('button', 'mini', '載入');
      load.addEventListener('click', () => {
        this.game.rules.loadPreset(p.name, true);
        this.game.bus.emit('toast', { text: `已載入規則組合「${p.name}」`, kind: 'good' });
      });
      const merge = el('button', 'mini', '合併');
      merge.addEventListener('click', () => this.game.rules.loadPreset(p.name, false));
      const del = el('button', 'mini danger', '刪除');
      del.addEventListener('click', () => this.game.rules.deletePreset(p.name));
      acts.append(load, merge, del);
      row.appendChild(acts);
      list.appendChild(row);
    }
  }

  refresh() {
    // 每秒刷新規則的影響數與預覽
    this.renderRules();
    this.renderPreview();
  }
}
