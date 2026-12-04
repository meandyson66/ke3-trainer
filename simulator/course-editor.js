(() => {
  'use strict';

  const player = window.KE3Player;
  const storage = window.KE3CourseStorage;
  const panel = document.getElementById('course-panel');
  const toggle = document.getElementById('course-action');
  const practicePicker = document.getElementById('practice-course');
  if (!player || !storage || !panel || !toggle || !practicePicker) return;

  const video = player.video;
  const builtinUrl = video.getAttribute('src');
  const initialVehicle = { engine: false, belt: false, handbrake: true, door: false };
  panel.innerHTML = `
    <div class="course-transport">
      <div class="course-row">
        <button id="course-play" type="button">播放</button>
        <output id="course-clock" aria-label="当前播放时间">00:00</output>
        <output id="course-mark-count">0 个踩点</output>
        <button id="course-save" class="course-accent" type="button">保存并练习</button>
      </div>
      <input id="course-seek" type="range" min="0" max="0" value="0" step="0.01" aria-label="视频进度">
    </div>
    <form id="course-save-form" hidden>
      <label for="course-name">路线名称</label>
      <div class="course-row">
        <input id="course-name" type="text" maxlength="80" required>
        <button id="course-store" class="course-accent" type="submit">保存</button>
        <button id="course-cancel-save" type="button">返回</button>
      </div>
      <p id="course-copy-note" hidden>使用新名称会另存一条路线。</p>
    </form>
    <p id="course-status" role="status">听到口令，直接操作驾驶舱</p>
    <details id="course-tools">
      <summary>换视频与更多</summary>
      <div class="course-row course-tool-buttons">
        <button id="course-choose" type="button">选择视频</button>
        <button id="course-rewind" type="button">重听 5 秒</button>
        <button id="course-import" type="button">导入练习包</button>
        <button id="course-export" type="button">导出练习包</button>
        <button id="course-builtin" type="button">返回内置课程</button>
        <input id="course-file" type="file" accept="video/*,.mp4,.mov,.webm,.m4v" hidden>
        <input id="course-package" type="file" accept=".ke3,application/octet-stream" hidden>
      </div>
      <details id="course-mark-list" hidden>
        <summary>查看和移除踩点</summary>
        <ol id="course-cues" aria-label="踩点列表"></ol>
      </details>
      <label id="course-library" hidden>已保存课程<select id="course-saved"></select></label>
    </details>`;

  const get = (id) => panel.querySelector(`#course-${id}`);
  const state = {
    draft: null, file: null, original: false, builtinFile: null, lastRecorded: null,
    position: null, busy: false, mode: null,
  };
  const recordHint = '听到口令，直接操作驾驶舱';
  const actionGroupGap = 1.5;
  const newCourseId = () => globalThis.crypto?.randomUUID?.() ??
    `course-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const time = (seconds) => {
    const ticks = Math.round(Math.max(0, Number.isFinite(seconds) ? seconds : 0) * 100);
    const minutes = Math.floor(ticks / 6000);
    const whole = Math.floor(ticks / 100) % 60;
    return `${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(ticks % 100).padStart(2, '0')}`;
  };
  const round = (value) => Math.round(value * 100) / 100;

  function report(message, error = false) {
    if (panel.hidden) {
      const notice = document.getElementById('cue-detail');
      if (notice) notice.textContent = message;
      return;
    }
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
    get('clock').textContent = time(video.currentTime).split('.')[0];
    get('play').textContent = video.paused ? '播放' : '暂停';
    const seek = get('seek');
    seek.max = ready ? video.duration : 0;
    seek.value = video.currentTime;
    updateControls();
  }

  function updateControls() {
    const ready = video.readyState >= 1 && Number.isFinite(video.duration) && video.duration > 0;
    panel.setAttribute('aria-busy', String(state.busy));
    for (const id of ['play', 'rewind', 'seek']) get(id).disabled = !ready || state.busy;
    const canSave = Boolean(state.draft?.cues.length) && !state.busy;
    get('save').disabled = !canSave;
    get('export').disabled = !canSave;
    get('store').disabled = !canSave;
    for (const id of ['choose', 'import', 'saved', 'builtin', 'name', 'cancel-save']) get(id).disabled = state.busy;
    practicePicker.disabled = state.busy;
    toggle.disabled = state.busy;
  }

  function resetDraft(file, duration, course = null) {
    const source = file ? storage.sourceFor(file) : null;
    const title = source ? source.name.replace(/\.[^.]+$/, '').slice(0, 80) || '自定义考场' : '汤泉考场 4 号线 · 自定义';
    state.draft = course ?? {
      id: newCourseId(),
      title, duration, source, cues: [], initial: initialVehicle,
    };
    state.file = file;
    state.original = !file;
    state.lastRecorded = null;
    state.position = null;
    get('name').value = state.draft.title;
    get('save-form').hidden = true;
    syncLibrary();
    renderMarks();
  }

  function syncLibrary() {
    const saved = get('saved');
    const id = state.draft?.id;
    saved.value = [...saved.options].some(({ value }) => value === id) ? id : '';
  }

  function syncPracticePicker() {
    const id = player.getCurrent().course?.id ?? '';
    practicePicker.value = [...practicePicker.options].some(({ value }) => value === id) ? id : '';
  }

  async function refreshLibrary() {
    const courses = await storage.list();
    get('saved').replaceChildren(new Option('选择已保存课程', ''), ...courses.map((course) => new Option(course.title, course.id)));
    practicePicker.replaceChildren(new Option('内置路线', ''), ...courses.map((course) => new Option(course.title, course.id)));
    get('library').hidden = !courses.length;
    syncLibrary();
    syncPracticePicker();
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
    const position = video.currentTime;
    try {
      const duration = await player.loadEditorVideo(file, course?.initial ?? initialVehicle);
      if (course && Math.abs(course.duration - duration) > .75) throw new Error('视频时长与练习包的踩点不符。');
      resetDraft(file, duration, course);
      get('tools').open = false;
      report(recordHint);
    } catch (error) {
      if (previous) await player.loadEditorVideo(previous, state.draft.initial).catch(() => {});
      else if (state.original) { player.leaveEditor(); player.enterEditor(); }
      movePlayhead(position);
      syncLibrary();
      throw error;
    }
    updateVideo();
  }

  function movePlayhead(seconds) {
    if (video.readyState < 1) return;
    const position = Math.max(0, Math.min(seconds, video.duration));
    state.lastRecorded = null;
    video.currentTime = position;
    restoreVehicle(position);
    updateVideo();
  }

  function playVideo() {
    if (video.ended) movePlayhead(0);
    restoreVehicle(video.currentTime);
    video.play().catch((error) => {
      if (panel.hidden || error.name === 'AbortError') return;
      get('tools').open = true;
      report(video.error ? '视频无法播放，请选择本机视频。' : '点「播放」继续踩点。', true);
    });
  }

  function restoreVehicle(position) {
    const earlierActions = state.draft.cues.filter((cue) => cue.at <= position).flatMap((cue) => cue.actions);
    player.resetEditorVehicle(state.draft.initial, earlierActions);
  }

  function recordAction({ action, time: seconds }) {
    if (panel.hidden || state.busy || !state.draft || video.paused || video.seeking ||
      video.readyState < 2 || !Object.hasOwn(player.actions, action)) return;
    const at = Math.min(round(seconds), Math.max(0, video.duration - .01));
    const cues = state.draft.cues;
    const previous = cues.findLast((cue) => cue.at <= at);
    const recent = state.lastRecorded;
    let cue;
    if (recent && previous === recent.cue && at >= recent.at && at - recent.at <= actionGroupGap) {
      if (previous.actions.length >= 32) {
        report('这个踩点已记录 32 个动作。', true);
        return;
      }
      cue = previous;
      cue.actions.push(action);
    } else {
      if (previous && (previous.at === at || at < previous.by)) {
        report('此处已有踩点，可在「换视频与更多」中调整。', true);
        return;
      }
      if (cues.length >= 1000) {
        report('一套课程最多保存 1000 个踩点。', true);
        return;
      }
      cue = { at, actions: [action], prompt: player.actions[action] };
      cues.splice(cues.indexOf(previous) + 1, 0, cue);
    }
    state.lastRecorded = { cue, at };
    refreshMarkCount();
    if (get('mark-list').open) renderMarks();
    report(`${time(at)} 已录${player.actions[action]}`);
  }

  function refreshMarkCount() {
    const count = state.draft?.cues.length ?? 0;
    get('mark-list').hidden = !count;
    get('mark-count').textContent = `${count} 个踩点`;
    updateControls();
  }

  function renderMarks() {
    const cues = state.draft?.cues ?? [];
    refreshMarkCount();
    const rows = cues.map((cue) => {
      const row = document.createElement('li');
      const locate = button(time(cue.at), () => { video.pause(); movePlayhead(cue.at); });
      locate.setAttribute('aria-label', `定位到 ${time(cue.at)}`);
      const activities = document.createElement('span');
      activities.textContent = cue.actions.map((action) => player.actions[action]).join('、');
      const remove = button('移除', () => {
        video.pause();
        state.lastRecorded = null;
        state.draft.cues = state.draft.cues.filter((mark) => mark !== cue);
        restoreVehicle(video.currentTime);
        renderMarks();
        report(`已移除 ${time(cue.at)} 的踩点。`);
      });
      remove.setAttribute('aria-label', `移除 ${time(cue.at)} 的踩点`);
      row.append(locate, activities, remove);
      return row;
    });
    get('cues').replaceChildren(...rows);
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
    if (restore) state.position = video.currentTime;
    state.lastRecorded = null;
    get('save-form').hidden = true;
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
    }
    report(recordHint);
    const resume = () => {
      if (state.position !== null) movePlayhead(state.position);
      if (!video.error && video.getAttribute('src')) playVideo();
      else {
        get('tools').open = true;
        report('选择视频后即可开始踩点。');
      }
    };
    if (state.file && state.file !== current.file) {
      run(async () => {
        await player.loadEditorVideo(state.file, state.draft.initial);
        resume();
      }, '正在读取视频…');
    } else resume();
    updateVideo();
    refreshLibrary().catch(() => {});
  }

  toggle.setAttribute('aria-controls', panel.id);
  toggle.setAttribute('aria-expanded', 'false');
  toggle.addEventListener('click', () => panel.hidden ? openEditor() : hideEditor());
  document.addEventListener('ke3-course-change', () => refreshLibrary().catch(() => {}));
  practicePicker.addEventListener('change', () => {
    const id = practicePicker.value;
    run(async () => {
      const project = id ? await storage.get(id) : null;
      if (id && !project?.file) throw new Error('此路线的视频未保存，请重新导入练习包。');
      await storage.setActive(id);
      state.draft = null;
      state.file = null;
      if (project) player.useCustom(project.course, project.file);
      else player.useBuiltin();
    }, '正在切换路线…').finally(syncPracticePicker);
  });
  for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'pause', 'play', 'ended', 'error', 'emptied']) {
    video.addEventListener(event, updateVideo);
  }
  video.addEventListener('pause', () => { state.lastRecorded = null; });
  document.addEventListener('ke3-control', ({ detail }) => recordAction(detail));
  get('mark-list').addEventListener('toggle', () => { if (get('mark-list').open) renderMarks(); });
  get('seek').addEventListener('input', (event) => movePlayhead(Number(event.target.value)));
  get('play').addEventListener('click', () => video.paused ? playVideo() : video.pause());
  get('rewind').addEventListener('click', () => { movePlayhead(video.currentTime - 5); playVideo(); });
  get('choose').addEventListener('click', () => { video.pause(); get('file').click(); });
  get('import').addEventListener('click', () => { video.pause(); get('package').click(); });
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
        playVideo();
      }, '正在读取视频…');
    });
  }
  get('saved').addEventListener('change', ({ target }) => {
    if (!target.value) return;
    run(async () => {
      const project = await storage.get(target.value);
      if (!project?.file) throw new Error('本机课程缺少视频，可重新导入练习包。');
      await loadDraft(project.file, project.course);
      playVideo();
    }, '正在打开课程…');
  });
  get('builtin').addEventListener('click', () => run(async () => {
    await storage.setActive(null);
    state.draft = null;
    state.file = null;
    player.useBuiltin();
    hideEditor(false);
  }));
  get('save').addEventListener('click', () => {
    video.pause();
    get('copy-note').hidden = ![...get('saved').options].some(({ value }) => value === state.draft.id);
    get('save-form').hidden = false;
    get('name').focus();
    get('name').select();
  });
  get('cancel-save').addEventListener('click', () => {
    get('save-form').hidden = true;
    get('save').focus();
  });
  get('save-form').addEventListener('submit', (event) => {
    event.preventDefault();
    if (!get('name').value.trim()) {
      get('name').value = '';
      get('name').reportValidity();
      return;
    }
    navigator.storage?.persist?.().catch(() => {});
    run(async () => {
      const { course, file } = await courseWithVideo();
      const saved = (await storage.list()).find(({ id }) => id === course.id);
      if (saved && saved.title !== course.title) course.id = newCourseId();
      const result = await storage.save(course, file);
      state.mode = 'custom';
      resetDraft(result.file, result.course.duration, result.course);
      player.useCustom(result.course, result.file);
      hideEditor(false);
      if (!result.persisted) {
        report('本机存储空间不足或不可用，此路线仅在当前页面保留。可在「踩点」导出练习包。');
      }
    }, '正在保存课程…');
  });
  get('export').addEventListener('click', () => run(async () => {
    video.pause();
    const { course, file } = await courseWithVideo();
    const packed = await storage.pack(course, file);
    const filename = course.title.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_');
    if (window.KE3Android) {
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
    const url = URL.createObjectURL(packed);
    const download = document.createElement('a');
    download.href = url;
    download.download = `${filename}.ke3`;
    document.body.append(download);
    download.click();
    download.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
    report('已导出练习包，学员可在手机上导入。');
  }, '正在打包视频与踩点…'));

  updateControls();
  refreshLibrary().catch(() => {});
})();
