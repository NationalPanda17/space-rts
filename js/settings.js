// Settings: volumes, graphics quality, edge scrolling. Kept in localStorage
// (a per-browser preference, separate from the game save).
(function () {
  'use strict';
  const KEY = 'space-rts-settings';
  const $ = (id) => document.getElementById(id);
  const DEFAULTS = { master: 0.8, music: 0.5, sfx: 0.7, voice: 0.8, quality: 'auto', edgeScroll: true, artStyle: 'classic' };

  let cfg = Object.assign({}, DEFAULTS);
  try { Object.assign(cfg, JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) { /* private mode etc. */ }
  // Auto quality arrived later: move anyone still on the old default over to it once.
  if (!cfg.autoMigrated) { if (cfg.quality === 'balanced') cfg.quality = 'auto'; cfg.autoMigrated = true; }
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

  function apply() {
    for (const k of ['master', 'music', 'sfx', 'voice']) SR.audio.setVolume(k, cfg[k]);
    if (SR.gfx.level !== cfg.quality) SR.gfx.setQuality(cfg.quality);
    if (SR.style.current !== cfg.artStyle) SR.style.set(cfg.artStyle);
    if (SR.state.rtsCamera) SR.state.rtsCamera.edgeScroll = cfg.edgeScroll;
  }

  const panel = $('settings');
  const row = (k, label) => `<label class="set-row"><span>${label}</span>
    <input type="range" min="0" max="1" step="0.05" data-k="${k}" value="${cfg[k]}" /><b data-v="${k}">${Math.round(cfg[k] * 100)}</b></label>`;
  panel.innerHTML = `<div class="set-head">SETTINGS</div>
    ${row('master', 'Master')}${row('music', 'Music')}${row('sfx', 'Effects')}${row('voice', 'Voice')}
    <label class="set-row"><span>Art style</span><select data-k="artStyle">
      ${Object.entries(SR.style.STYLES).map(([k, s]) => `<option value="${k}" title="${s.desc}">${s.name}</option>`).join('')}
    </select></label>
    <label class="set-row"><span>Graphics</span><select data-k="quality">
      <option value="auto">Auto (adapts to your GPU)</option><option value="high">High (retina)</option><option value="balanced">Balanced</option><option value="performance">Performance</option>
    </select></label>
    <div class="set-note" id="set-auto"></div>
    <label class="set-row chk"><input type="checkbox" data-k="edgeScroll" ${cfg.edgeScroll ? 'checked' : ''} /> Scroll at screen edges</label>
    <div class="set-note">Sound starts after your first click or key press.</div>`;
  panel.querySelector('[data-k="quality"]').value = cfg.quality;
  panel.querySelector('[data-k="artStyle"]').value = cfg.artStyle;

  panel.addEventListener('input', (e) => {
    const k = e.target.dataset.k;
    if (!k) return;
    cfg[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.type === 'range' ? +e.target.value : e.target.value;
    const v = panel.querySelector(`[data-v="${k}"]`);
    if (v) v.textContent = Math.round(cfg[k] * 100);
    apply();
    store();
    autoNote();
  });
  panel.addEventListener('keydown', (e) => e.stopPropagation());

  $('btn-settings').addEventListener('click', (e) => {
    e.stopPropagation();
    panel.classList.toggle('hidden');
  });
  addEventListener('pointerdown', (e) => {
    if (!panel.classList.contains('hidden') && !panel.contains(e.target) && e.target.id !== 'btn-settings') panel.classList.add('hidden');
  });

  // Click sound for every HUD button.
  document.addEventListener('click', (e) => { if (e.target.closest('button')) SR.audio.ui('click'); });

  const autoNote = () => {
    const el = $('set-auto');
    if (el) el.textContent = SR.gfx.level === 'auto' ? `Auto is rendering at ${SR.gfx.scaleLabel} resolution.` : '';
  };
  cfg.onAutoChange = autoNote;
  apply();
  store();
  autoNote();
  // The camera is created after the save loads; set edge scrolling once it exists.
  const wait = setInterval(() => { if (SR.state.rtsCamera) { SR.state.rtsCamera.edgeScroll = cfg.edgeScroll; clearInterval(wait); } }, 200);
  SR.settings = cfg;
})();
