(() => {
  'use strict';

  const player = window.KE3Player;
  const storage = window.KE3CourseStorage;
  const panel = document.getElementById('course-panel');
  const toggle = document.getElementById('course-action');
  if (!player || !storage || !panel || !toggle) return;

  const video = player.video;
  const builtinUrl = video.getAttribute('src');
  const initialVehicle = { engine: false, belt: false, handbrake: true, door: false };
  panel.innerHTML = `
    <div class="course-head">
      <div><h2>踩点录制</h2><p id="course-source-name" hidden></p></div>
      <button id="course-choose" type="button">选择视频</button>
    </div>
    <div class="course-transport">
      <input id="course-seek" type="range" min="0" max="0" value="0" step="0.01" aria-label="视频进度">
      <div class="course-row">
        <button id="course-play" type="button">播放</button>
        <button id="course-rewind" type="button">重听 5 秒</button>
        <output id="course-clock" aria-label="当前播放时间">00:00.00</output>
        <button id="course-mark" class="course-accent" type="button">踩点</button>
      </div>
    </div>
    <div id="course-recording" hidden>
      <div class="course-record-heading"><span class="course-live-dot" aria-hidden="true"></span>正在录制<span id="course-record-time"></span></div>
      <p>直接操作驾驶舱，动作会按顺序记下。</p>
      <ol id="course-actions" aria-label="已录动作"></ol>
      <div class="course-row">
        <button id="course-cancel" type="button">取消</button>
        <button id="course-undo" type="button">撤销上一步</button>
        <button id="course-save-mark" class="course-accent" type="button">保存踩点</button>
      </div>
    </div>
    <p id="course-status" role="status" aria-live="polite"></p>
    <details id="course-mark-list" hidden>
      <summary id="course-mark-count">已标记 0 个踩点</summary>
      <ol id="course-cues" aria-label="踩点列表"></ol>
    </details>
    <div class="course-row course-finish">
      <button id="course-save" class="course-accent" type="button">保存并练习</button>
    </div>
    <details id="course-tools">
      <summary>练习包与已保存课程</summary>
      <div class="course-row course-tool-buttons">
        <button id="course-import" type="button">导入练习包</button>
        <button id="course-export" type="button">导出练习包</button>
        <button id="course-builtin" type="button">返回内置课程</button>
        <input id="course-file" type="file" accept="video/*,.mp4,.mov,.webm,.m4v" hidden>
        <input id="course-package" type="file" accept=".ke3,application/octet-stream" hidden>
      </div>
      <label id="course-library" hidden>已保存课程<select id="course-saved"></select></label>
      <label id="course-name-field" hidden>课程名称<input id="course-name" type="text" maxlength="80"></label>
    </details>`;

  const get = (id) => panel.querySelector(`#course-${id}`);
  const state = { draft: null, file: null, original: false, builtinFile: null, recording: null, busy: false, mode: null };
  const time = (seconds) => {
    const ticks = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 100);
    const minutes = Math.floor(ticks / 6000);
    const whole = Math.floor(ticks / 100) % 60;
    return `${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ticks % 100).padStart(2, '0')}`;
  };
  const round = (value) => Math.round(value * 100) / 100;

  function report(message, error = false) {
    const status = get('status');
    status.textContent = message;
    status.classList.toggle('has-error', error);
  }

  function button(text, onClick) {
    const element = document.createElement('button');
    element.type = 'button';
    element.textContent = text;
    element.addEventListener('click', onClick);
    return element;
  }

  function updateVideo() {
    if (panel.hidden) return;
    const ready = video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0;
    if (state.original && state.draft && ready) state.draft.duration = video.duration;
    get('clock').textContent = time(video.currentTime);
    get('play').textContent = video.paused ? '播放' : '暂停';
    const seek = get('seek');
    seek.max = ready ? video.duration : 0;
    seek.value = video.currentTime;
    updateControls();
  }

  function updateControls() {
    const ready = video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0;
    const recording = state.recording;
    panel.dataset.recording = String(Boolean(recording));
    panel.setAttribute('aria-busy', String(state.busy));
    get('recording').hidden = !recording;
    const actions = recording?.actions ?? [];
    get('undo').disabled = !actions.length;
    get('save-mark').disabled = !actions.length;
    for (const id of ['play', 'rewind', 'seek', 'mark']) get(id).disabled = !ready || state.busy || Boolean(recording);
    const canSave = Boolean(state.draft?.cues.length) && !state.busy && !recording;
    get('save').disabled = !canSave;
    get('export').disabled = !canSave;
    for (const id of ['choose', 'import', 'saved', 'builtin']) get(id).disabled = state.busy;
    toggle.disabled = state.busy;
  }

  function resetDraft(file, duration, course = null) {
    const source = file ? storage.sourceFor(file) : null;
    const title = source ? source.name.replace(/\.[^.]+$/, '').slice(0, 80) || '自定义考场' : '汤泉考场 4 号线 · 自定义';
    state.draft = course ?? {
      id: globalThis.crypto?.randomUUID?.() ?? `course-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title, duration, source, cues: [], initial: initialVehicle,
    };
    state.file = file;
    state.original = !file;
    state.recording = null;
    get('name').value = state.draft.title;
    get('name-field').hidden = false;
    const sourceName = get('source-name');
    sourceName.hidden = false;
    sourceName.textContent = source?.name || '内置教学视频';
    syncLibrary();
    renderMarks();
    renderRecording();
  }

  function syncLibrary() {
    const saved = get('saved');
    const id = state.draft?.id;
    saved.value = [...saved.options].some(({ value }) => value === id) ? id : '';
  }

  async function refreshLibrary() {
    const courses = await storage.list();
    get('saved').replaceChildren(new Option('选择已保存课程', ''), ...courses.map((course) => new Option(course.title, course.id)));
    get('library').hidden = !courses.length;
    syncLibrary();
  }

  async function run(operation, message) {
    if (state.busy) return;
    state.busy = true;
    updateControls();
    if (message) report(message);
    try { await operation(); }
    catch (error) { report(error.message || '请重试。', true); }
    finally { state.busy = false; updateControls(); }
  }

  async function loadDraft(file, course = null) {
    const previous = state.file;
    try {
      const duration = await player.loadEditorVideo(file, course?.initial ?? initialVehicle);
      if (course && Math.abs(course.duration - duration) > .75) throw new Error('视频时长与练习包的踩点不符。');
      resetDraft(file, duration, course);
      get('tools').open = false;
      report('播放视频，听完口令后点「踩点」。');
    } catch (error) {
      if (previous) await player.loadEditorVideo(previous, state.draft.initial).catch(() => {});
      else if (state.original) { player.leaveEditor(); player.enterEditor(); }
      syncLibrary();
      throw error;
    }
    updateVideo();
  }

  function movePlayhead(seconds) {
    if (video.readyState < 1) return;
    video.currentTime = Math.max(0, Math.min(seconds, video.duration));
    updateVideo();
  }

  function playVideo() {
    video.play().catch(() => report('视频无法播放，请选择可播放的 MP4 或 WebM 文件。', true));
  }

  function resetVehicle() {
    const recording = state.recording;
    if (!recording) return;
    const earlierActions = state.draft.cues.filter((cue) => cue.at < recording.at).flatMap((cue) => cue.actions);
    player.resetEditorVehicle(state.draft.initial, [...earlierActions, ...recording.actions]);
  }

  function startRecording(previous = null) {
    if (!state.draft || state.recording || video.readyState < 1 || state.busy) return;
    video.pause();
    const at = previous?.at ?? round(Math.min(video.currentTime, Math.max(0, video.duration - .02)));
    const sameTime = state.draft.cues.find((cue) => cue.at === at);
    const existing = previous || sameTime;
    state.recording = { at, previous: existing, actions: [] };
    if (previous) movePlayhead(at);
    resetVehicle();
    renderRecording();
    report(existing ? '在原时间点重新录制。' : '');
  }

  function renderRecording() {
    const recording = state.recording;
    if (recording) get('record-time').textContent = time(recording.at);
    const chips = (recording?.actions ?? []).map((action) => {
      const chip = document.createElement('li');
      chip.textContent = player.actions[action];
      return chip;
    });
    get('actions').replaceChildren(...chips);
    updateControls();
  }

  function saveMark() {
    const recording = state.recording;
    if (!recording?.actions.length) return;
    const { at, previous, actions } = recording;
    const cue = { ...previous, at, actions, prompt: previous?.prompt || player.actions[actions[0]] };
    const cues = [...state.draft.cues.filter((mark) => mark !== previous), cue].sort((a, b) => a.at - b.at);
    if (cues.some((mark, index) => mark.by > cues[index + 1]?.at)) {
      report('这个踩点和相邻的限时踩点重叠，请选择其他时间。', true);
      return;
    }
    if (cues.length > 1000) {
      report('一套课程最多保存 1000 个踩点。', true);
      return;
    }
    state.draft.cues = cues;
    state.recording = null;
    renderMarks();
    renderRecording();
    report(`已保存 ${time(at)} 的踩点。`);
    playVideo();
  }

  function renderMarks() {
    const cues = state.draft?.cues ?? [];
    get('mark-list').hidden = !cues.length;
    get('mark-count').textContent = `已标记 ${cues.length} 个踩点`;
    const rows = cues.map((cue) => {
      const row = document.createElement('li');
      const locate = button(time(cue.at), () => { video.pause(); movePlayhead(cue.at); });
      locate.setAttribute('aria-label', `定位到 ${time(cue.at)}`);
      const activities = document.createElement('span');
      activities.textContent = cue.actions.map((action) => player.actions[action]).join('、');
      const rerecord = button('重录', () => startRecording(cue));
      const remove = button('移除', () => {
        state.draft.cues = state.draft.cues.filter((mark) => mark !== cue);
        renderMarks();
        report(`已移除 ${time(cue.at)} 的踩点。`);
      });
      rerecord.setAttribute('aria-label', `重录 ${time(cue.at)} 的踩点`);
      remove.setAttribute('aria-label', `移除 ${time(cue.at)} 的踩点`);
      row.append(locate, activities, rerecord, remove);
      return row;
    });
    get('cues').replaceChildren(...rows);
    updateControls();
  }

  async function courseWithVideo() {
    let file = state.file || (state.original ? state.builtinFile : null);
    if (!file && state.original) {
      try {
        const response = await fetch(builtinUrl);
        if (!response.ok) throw new Error();
        file = new File([await response.blob()], '驾考科目三.MP4', { type: 'video/mp4' });
        state.builtinFile = file;
      } catch {
        throw new Error('当前页面无法打包内置视频。请用「打开电脑练习」启动本地服务，或选择本机视频后录制。');
      }
    }
    const title = get('name').value.trim() || state.draft.title;
    return { file, course: storage.validate({ ...state.draft, title, source: state.draft.source || storage.sourceFor(file) }) };
  }

  function hideEditor(restore = true) {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    if (restore) player.leaveEditor();
  }

  function openEditor() {
    player.enterEditor();
    panel.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    const current = player.getCurrent();
    if (state.mode !== current.type) state.draft = null;
    state.mode = current.type;
    if (!state.draft) {
      if (current.course && current.file) resetDraft(current.file, current.course.duration, current.course);
      else resetDraft(null, video.duration);
      get('tools').open = video.error !== null || !video.getAttribute('src');
      report('播放视频，听完口令后点「踩点」。');
    } else if (state.file && state.file !== current.file) {
      run(async () => {
        await player.loadEditorVideo(state.file, state.draft.initial);
        if (state.recording) { movePlayhead(state.recording.at); resetVehicle(); }
      }, '正在读取视频…');
    } else if (state.recording) {
      movePlayhead(state.recording.at);
      resetVehicle();
    }
    updateVideo();
    refreshLibrary().catch(() => {});
    const bounds = panel.getBoundingClientRect();
    if (bounds.top < 0 || bounds.bottom > window.innerHeight) panel.scrollIntoView({ block: 'nearest' });
  }

  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => panel.hidden ? openEditor() : hideEditor());
  for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'pause', 'play', 'ended', 'error', 'emptied']) {
    video.addEventListener(event, updateVideo);
  }
  document.addEventListener('ke3-control', ({ detail }) => {
    if (panel.hidden || !state.recording || !Object.hasOwn(player.actions, detail.action) || detail.action.startsWith('wheel:')) return;
    if (state.recording.actions.length >= 32) { report('一个踩点最多录制 32 个动作。', true); return; }
    state.recording.actions.push(detail.action);
    renderRecording();
  });
  get('seek').addEventListener('input', (event) => movePlayhead(Number(event.target.value)));
  get('play').addEventListener('click', () => video.paused ? playVideo() : video.pause());
  get('rewind').addEventListener('click', () => { movePlayhead(video.currentTime - 5); playVideo(); });
  get('mark').addEventListener('click', () => startRecording());
  get('save-mark').addEventListener('click', saveMark);
  get('undo').addEventListener('click', () => { state.recording.actions.pop(); resetVehicle(); renderRecording(); });
  get('cancel').addEventListener('click', () => { state.recording.actions = []; resetVehicle(); state.recording = null; renderRecording(); });

  get('choose').addEventListener('click', () => get('file').click());
  get('import').addEventListener('click', () => get('package').click());
  for (const [input, wantsPackage] of [['file', false], ['package', true]]) {
    get(input).addEventListener('change', (event) => {
      const file = event.target.files[0];
      event.target.value = '';
      if (!file) return;
      run(async () => {
        if (wantsPackage) {
          const imported = await storage.unpack(file);
          await loadDraft(imported.file, imported.course);
        } else await loadDraft(file);
      }, '正在读取视频…');
    });
  }
  get('saved').addEventListener('change', ({ target }) => {
    if (!target.value) return;
    run(async () => {
      const project = await storage.get(target.value);
      if (!project?.file) throw new Error('本机课程缺少视频，可重新导入练习包。');
      await loadDraft(project.file, project.course);
    }, '正在打开课程…');
  });
  get('builtin').addEventListener('click', () => run(async () => {
    await storage.setActive(null);
    state.draft = null;
    state.file = null;
    player.useBuiltin();
    hideEditor(false);
  }));
  get('save').addEventListener('click', () => run(async () => {
    const { course, file } = await courseWithVideo();
    const result = await storage.save(course, file);
    state.mode = 'custom';
    resetDraft(result.file, result.course.duration, result.course);
    player.useCustom(result.course, result.file);
    hideEditor(false);
    if (!result.persisted) {
      const notice = document.getElementById('cue-detail');
      if (notice) notice.textContent = '课程已载入当前页面。本机存储不足，建议在「踩点」导出练习包。';
    }
  }, '正在保存课程…'));
  get('export').addEventListener('click', () => run(async () => {
    const { course, file } = await courseWithVideo();
    const packed = await storage.pack(course, file);
    const url = URL.createObjectURL(packed);
    const download = document.createElement('a');
    if (window.KE3Android) {
      URL.revokeObjectURL(url);
      const destination = await new Promise((resolve, reject) => {
        window.ke3ExportDestination = (ready) => {
          delete window.ke3ExportDestination;
          resolve(ready);
        };
        try {
          window.KE3Android.choose(`${filename}.ke3`);
        } catch (error) {
          delete window.ke3ExportDestination;
          reject(error);
        }
      });
      if (!destination) { report('已取消导出。'); return; }
      try {
        for (let offset = 0; offset < packed.size; offset += 65536) {
          const bytes = new Uint8Array(await packed.slice(offset, offset + 65536).arrayBuffer());
          if (!window.KE3Android.write(btoa(String.fromCharCode(...bytes)))) {
            throw new Error('写入练习包失败。');
          }
        }
      } catch (error) {
        window.KE3Android.finish();
        throw error;
      }
      if (!window.KE3Android.finish()) throw new Error('保存练习包失败。');
      report('已导出练习包，学员可在手机上导入。');
      return;
    }
    download.href = url;
    const filename = course.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
    download.download = `${filename}.ke3`;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    report('已导出练习包，学员可在手机上导入。');
  }, '正在打包视频与踩点…'));

  updateControls();
})();
