(() => {
  'use strict';

  const element = (id) => document.getElementById(id);
  const sim = element('sim');
  const video = element('lesson-video');
  const builtInLesson = window.KE3_LESSON;
  const builtInSource = video.getAttribute('src') || 'assets/lesson.mp4';
  const builtInPoster = video.getAttribute('poster');
  let lesson = builtInLesson;
  let customCourse = null;
  let customFile = null;
  let sourceRevision = 0;
  let sourceFailure = '';
  let editor = null;
  let restoredTime = null;
  const actions = {
    'lamp:off': '关闭灯光', 'lamp:side': '开启示廓灯', 'lamp:low': '开启近光灯',
    'lamp:high': '开启远光灯', 'lamp:flash': '交替使用远近光灯',
    'hazard:toggle': '按下危险报警灯', 'hazard:on': '开启危险报警灯', 'hazard:off': '关闭危险报警灯',
    'signal:left': '打开左转向灯', 'signal:right': '打开右转向灯',
    'clutch:press': '将离合踩到底', 'clutch:half': '半抬离合', 'clutch:release': '松开离合',
    'brake:press': '踩下刹车', 'brake:release': '松开刹车',
    'throttle:press': '踩下油门', 'throttle:release': '松开油门',
    'handbrake:up': '拉起手刹', 'handbrake:down': '松开手刹',
    'wheel:left': '向左转方向盘', 'wheel:right': '向右转方向盘', 'wheel:center': '方向盘回正',
    'belt:fasten': '系上安全带', 'belt:release': '解开安全带',
    'engine:start': '启动发动机', 'engine:stop': '关闭发动机', 'horn:press': '按喇叭',
    'door:open': '打开车门', 'door:close': '关好车门', 'car:inspect': '绕车检查',
    'seat:adjust': '调整座椅',
  };
  for (const gear of ['1', '2', '3', '4', '5', 'N', 'R']) {
    actions[`gear:${gear}`] = `挂${{ N: '空挡', R: '倒挡' }[gear] ?? `${gear}挡`}`;
  }

  const phaseLabels = {
    ready: '准备就绪', loading: '读取视频', playing: '正在播放', paused: '已暂停',
    answer: '等待操作', wrong: '操作有误', complete: '训练完成', error: '视频异常', editor: '踩点编辑',
  };
  const gearSpeedLimits = { R: 13, 1: 25, 2: 45, 3: 68, 4: 95, 5: 120 };
  const signalDuration = 10_000;
  const reactionTime = 5_000;
  const controlButtons = [...document.querySelectorAll('[data-action]')];
  const wheel = element('wheel');
  const pedals = [...document.querySelectorAll('[data-pedal]')];
  const handledPointers = new Map();
  const controlMenu = document.querySelector('.control-menu');
  const controlMenuButton = controlMenu?.querySelector('summary');
  let cueIndex = 0;
  let actionIndex = 0;
  let errors = 0;
  let phase = 'ready';
  let failure = '';
  let passed = '';
  let cueOpen = false;
  let answerDeadline = 0;
  let answerTimeLeft = reactionTime;
  let cueVehicle = null;
  let vehicle = newVehicle();
  let resumePhase = 'playing';
  let playAttempt = 0;
  let startWhenLoaded = false;
  let objectUrl;
  let flashUntil = 0;
  let hornUntil = 0;
  let audioContext;
  let drawnMotion = '';

  function newVehicle(initial) {
    return {
      lamp: 'off', baseLamp: initial?.lamp ?? 'off', hazard: false, signal: 'center', signalUntil: 0,
      gear: 'N', handbrake: true,
      belt: false, engine: false, door: false, wheel: 0, clutch: 0, brake: 0, throttle: 0,
      speed: 0, rpm: 0, ...initial,
    };
  }

  const getCue = () => lesson?.cues?.[cueIndex];
  const lessonStart = () => lesson?.start ?? 0;
  const lessonEnd = () => lesson?.end ?? lesson?.duration ?? 0;
  const hasVideoSource = () => !customCourse || Boolean(customFile);
  const missingFile = '此课程的踩点已保存。请在顶部「踩点」中重新选择课程原视频。';
  const actionName = (action) => actions[action] ?? '这项操作';
  const timeText = (seconds) => {
    const integer = Math.floor(Number.isFinite(seconds) ? Math.max(0, seconds) : 0);
    return `${String(Math.floor(integer / 60)).padStart(2, '0')}:${String(integer % 60).padStart(2, '0')}`;
  };
  function setText(id, value) {
    const target = element(id);
    if (target && target.textContent !== value) target.textContent = value;
  }

  function render() {
    const cue = getCue();
    let title = '';
    let detail = '';
    let primary = '开始训练';
    if (phase === 'loading') {
      primary = '正在读取';
    } else if (phase === 'playing') {
      detail = passed;
      primary = '暂停训练';
    } else if (phase === 'answer') {
      title = cue.prompt;
      detail = cueHint(cue);
      primary = '暂停训练';
    } else if (phase === 'paused') {
      title = cueOpen ? cue.prompt : '';
      detail = cueOpen ? cueHint(cue) : '';
      primary = '继续训练';
    } else if (phase === 'wrong') {
      title = cue?.prompt ?? '重试当前操作';
      detail = `${failure} ${cue ? cueHint(cue) : ''}`;
      primary = '重试本步';
    } else if (phase === 'complete') {
      detail = `完成 ${lesson.cues.length} 项练习，重试 ${errors} 次。`;
      primary = '再练一次';
    } else if (phase === 'error') {
      detail = failure;
      primary = hasVideoSource() ? '重试播放' : '选择视频';
    }
    sim.dataset.phase = phase;
    sim.dataset.mode = editor ? 'editor' : 'practice';
    setText('cue-status', phaseLabels[phase]);
    setText('cue-title', title);
    setText('cue-detail', detail);
    renderCountdown(performance.now());
    setText('cue-progress', `${cueIndex}/${lesson?.cues?.length ?? 0}`);
    setText('error-count', `${errors}`);
    setText('primary-label', primary);
    const primaryButton = element('primary-action');
    primaryButton.disabled = Boolean(editor) || !lesson || phase === 'loading';
    primaryButton.setAttribute('aria-label', primary);
    renderTimeline();
    renderVehicle();
  }

  function renderCountdown(now) {
    const remaining = phase === 'answer' ? Math.max(0, answerDeadline - now) : answerTimeLeft;
    const visible = phase === 'answer' || (phase === 'paused' && cueOpen);
    setText('cue-countdown', visible ? `剩余 ${Math.ceil(remaining / 1000)} 秒` : '');
  }

  function cueHint(cue) {
    const action = actionName(cue.actions[actionIndex]);
    if (cue.actions.length > 1) return `第 ${actionIndex + 1} 步，共 ${cue.actions.length} 步 · ${action}。`;
    return cue.hint || `请${action}。`;
  }

  function renderTimeline() {
    const duration = Number.isFinite(video.duration) ? video.duration : editor ? 0 : lesson?.duration ?? 0;
    const current = video.readyState ? video.currentTime : editor ? 0 : lessonStart();
    const fill = element('timeline-fill');
    if (fill) fill.style.width = `${duration > 0 ? Math.min(100, current / duration * 100) : 0}%`;
    setText('time-current', timeText(current));
    setText('time-total', timeText(duration));
  }

  function setIndicator(id, active) {
    const indicator = element(id);
    if (!indicator || indicator.dataset.active === String(active)) return;
    indicator.classList.toggle('is-active', active);
    indicator.dataset.active = String(active);
    indicator.setAttribute('aria-label', `${indicator.dataset.label}${active ? '开启' : '关闭'}`);
  }

  function renderVehicle() {
    const now = performance.now();
    const flashing = now < flashUntil;
    const expected = phase === 'answer' ? getCue()?.actions[actionIndex] : '';
    sim.dataset.expected = expected || '';
    sim.dataset.engine = String(vehicle.engine);
    sim.dataset.lamp = flashing ? 'high' : vehicle.lamp;
    sim.dataset.baseLamp = vehicle.baseLamp;
    sim.dataset.signal = vehicle.hazard ? 'hazard' : vehicle.signal;
    sim.dataset.handbrake = vehicle.handbrake ? 'up' : 'down';
    sim.dataset.belt = vehicle.belt ? 'fasten' : 'release';
    sim.dataset.door = vehicle.door ? 'open' : 'close';
    setIndicator('parking-indicator', vehicle.handbrake);
    setIndicator('left-indicator', vehicle.hazard || vehicle.signal === 'left');
    setIndicator('right-indicator', vehicle.hazard || vehicle.signal === 'right');
    setIndicator('position-light-indicator', vehicle.baseLamp === 'side' || vehicle.baseLamp === 'low');
    setIndicator('low-beam-indicator', vehicle.lamp === 'low');
    setIndicator('high-beam-indicator', flashing || vehicle.lamp === 'high');
    setText('gear-value', vehicle.gear);
    drawWheel(vehicle.wheel);
    const held = new Set([
      `lamp:${vehicle.lamp}`, `signal:${vehicle.signal}`, `gear:${vehicle.gear}`,
      `door:${sim.dataset.door}`, `belt:${sim.dataset.belt}`, `handbrake:${sim.dataset.handbrake}`,
      `hazard:${vehicle.hazard ? 'on' : 'off'}`,
    ]);
    if (vehicle.engine) held.add('engine:toggle').add('engine:start');
    if (vehicle.belt) held.add('belt:toggle');
    if (vehicle.door) held.add('door:toggle');
    if (vehicle.handbrake) held.add('handbrake:toggle');
    if (vehicle.hazard) held.add('hazard:toggle');
    if (flashing) held.add('lamp:flash');
    if (now < hornUntil) held.add('horn:press');
    let menuHasExpected = false;
    controlButtons.forEach((button) => {
      const active = held.has(button.dataset.action);
      const highlighted = expected && actionMatches(expected, normalize(button.dataset.action), button.dataset.action);
      button.classList.toggle('is-active', active);
      button.classList.toggle('is-expected', Boolean(highlighted));
      menuHasExpected ||= Boolean(highlighted && controlMenu?.contains(button));
      if (button.hasAttribute('aria-pressed')) button.setAttribute('aria-pressed', String(active));
    });
    controlMenuButton?.classList.toggle('is-expected', menuHasExpected);
    for (const pedal of pedals) {
      pedal.classList.toggle('is-expected', expected?.startsWith(`${pedal.dataset.pedal}:`));
      drawPedal(pedal, vehicle[pedal.dataset.pedal]);
    }
    renderMotion();
  }

  function drawWheel(angle) {
    wheel?.style.setProperty('--wheel-angle', `${Math.round(angle)}deg`);
    setText('steering-value', `${angle < -12 ? '左 ' : angle > 12 ? '右 ' : ''}${Math.abs(Math.round(angle))}°`);
  }

  function drawPedal(pedal, pressure) {
    pedal.style.setProperty('--travel', `${pressure}`);
    pedal.classList.toggle('active', pressure > 0);
    pedal.classList.toggle('half', pedal.dataset.pedal === 'clutch' && pressure > 0 && pressure < 1);
    if (pedal.hasAttribute('aria-pressed')) pedal.setAttribute('aria-pressed', String(pressure > 0));
  }

  function renderMotion() {
    const speed = Math.round(vehicle.speed);
    const rpm = Math.round(vehicle.rpm / 10) * 10;
    const nextDrawnMotion = `${speed}/${rpm}`;
    if (nextDrawnMotion === drawnMotion) return;
    drawnMotion = nextDrawnMotion;
    setText('speed-value', `${speed}`);
    setText('rpm-value', `${rpm}`);
    sim.style.setProperty('--speed-angle', `${Math.min(220, speed) / 220 * 240 - 120}deg`);
    sim.style.setProperty('--rpm-angle', `${Math.min(8000, rpm) / 8000 * 240 - 120}deg`);
  }

  function pauseMedia() {
    playAttempt += 1;
    video.pause();
  }

  function playMedia(nextPhase = 'playing') {
    phase = nextPhase;
    render();
    const attempt = ++playAttempt;
    video.play().catch((error) => {
      if (attempt !== playAttempt) return;
      if (error.name === 'NotAllowedError' && !video.error) {
        if (nextPhase === 'answer') { pauseTraining(); return; }
        resumePhase = nextPhase === 'loading' ? 'playing' : nextPhase;
        phase = 'paused';
        render();
      } else mediaError(mediaErrorMessage());
    });
  }

  function seek(time) {
    if (Math.abs(video.currentTime - time) > .02) video.currentTime = time;
    renderTimeline();
  }

  function resetTraining(start = false) {
    if (editor || !lesson) return;
    pauseMedia();
    cueIndex = 0;
    actionIndex = 0;
    errors = 0;
    failure = '';
    passed = '';
    cueOpen = false;
    cueVehicle = null;
    startWhenLoaded = false;
    restoredTime = null;
    vehicle = newVehicle(lesson.initial);
    flashUntil = hornUntil = 0;
    failure = !hasVideoSource() ? missingFile : sourceFailure || (video.error ? mediaErrorMessage() : '');
    phase = failure ? 'error' : 'ready';
    if (video.readyState) seek(lessonStart());
    if (start && !failure) startTraining();
    else render();
  }

  function startTraining() {
    if (video.readyState < 1) {
      startWhenLoaded = true;
      playMedia('loading');
      return;
    }
    seek(lessonStart());
    playMedia();
  }

  function mediaError(message) {
    pauseMedia();
    startWhenLoaded = false;
    phase = 'error';
    sourceFailure = message;
    failure = message;
    render();
  }

  function mediaErrorMessage() {
    if (!hasVideoSource()) return missingFile;
    if (video.error?.code === 3 || video.error?.code === 4) {
      return '视频无法读取。请在顶部「踩点」中重新选择可播放的 MP4（H.264 视频、AAC 音频）。';
    }
    return '可重试播放，或在顶部「踩点」中选择本地原视频。';
  }

  function loadMedia(source, poster) {
    if (poster) video.setAttribute('poster', poster);
    else video.removeAttribute('poster');
    if (source) video.src = source;
    else video.removeAttribute('src');
    video.load();
  }

  function loadPracticeMedia() {
    loadMedia(hasVideoSource() ? objectUrl || builtInSource : '', customCourse ? '' : builtInPoster);
    sim.dataset.source = customCourse ? 'custom' : 'builtin';
  }

  function switchMedia() {
    sourceRevision += 1;
    sourceFailure = '';
    closeEditor();
    pauseMedia();
    const previousUrl = objectUrl;
    objectUrl = customFile ? URL.createObjectURL(customFile) : undefined;
    loadPracticeMedia();
    if (previousUrl) URL.revokeObjectURL(previousUrl);
    if (lesson) resetTraining();
    else { phase = 'ready'; render(); }
  }

  function useCustom(course, file) {
    const normalized = window.KE3CourseStorage.validate(course);
    if (file && (!(file instanceof Blob) || file.size !== normalized.source.size)) {
      throw new Error('请选择与课程踩点记录相符的本地视频。');
    }
    customCourse = normalized;
    customFile = file || null;
    lesson = { ...normalized };
    switchMedia();
  }

  function useBuiltin() {
    customCourse = null;
    customFile = null;
    lesson = builtInLesson;
    switchMedia();
  }

  function getCurrentCourse() {
    return customCourse
      ? { type: 'custom', course: structuredClone(customCourse), file: customFile }
      : { type: 'builtin', course: null, file: null };
  }

  function enterEditor() {
    if (editor) return;
    pauseTraining();
    sourceRevision += 1;
    editor = {
      position: restoredTime ?? video.currentTime, phase, sourceChanged: false,
      vehicle: { ...vehicle, brake: 0, throttle: 0 },
      url: null, load: null,
    };
    phase = 'editor';
    resetEditorVehicle(customCourse?.initial);
    render();
  }

  function releaseEditorSource() {
    editor.load?.abort();
    if (editor.url) URL.revokeObjectURL(editor.url);
    editor.url = null;
    editor.load = null;
  }

  function clearEditorVideo() {
    if (!editor) return;
    pauseMedia();
    releaseEditorSource();
    editor.sourceChanged = true;
    loadMedia('');
    renderTimeline();
  }

  function loadEditorVideo(file, initial) {
    if (!(file instanceof Blob) || !file.size) return Promise.reject(new Error('请选择可播放的本地视频文件。'));
    enterEditor();
    pauseMedia();
    releaseEditorSource();
    editor.sourceChanged = true;
    editor.url = URL.createObjectURL(file);
    editor.load = new AbortController();
    const signal = editor.load.signal;
    resetEditorVehicle(initial);
    return new Promise((resolve, reject) => {
      const finish = () => {
        clearTimeout(timeout);
        video.removeEventListener('loadedmetadata', loaded);
        video.removeEventListener('error', failed);
        signal.removeEventListener('abort', aborted);
      };
      const failed = () => {
        finish();
        reject(new Error('浏览器无法读取这段视频。请选择可播放的 MP4（H.264 / AAC）或 WebM。'));
      };
      const loaded = () => {
        if (!Number.isFinite(video.duration) || video.duration <= 0 || !video.videoWidth) return failed();
        finish();
        resolve(video.duration);
      };
      const aborted = () => {
        finish();
        reject(new DOMException('视频选择已更改。', 'AbortError'));
      };
      const timeout = setTimeout(failed, 15000);
      video.addEventListener('loadedmetadata', loaded);
      video.addEventListener('error', failed);
      signal.addEventListener('abort', aborted, { once: true });
      loadMedia(editor.url);
      renderTimeline();
    });
  }

  function resetEditorVehicle(initial, previousActions = []) {
    if (!editor) return;
    vehicle = newVehicle(initial);
    flashUntil = hornUntil = 0;
    for (const original of previousActions) {
      const action = normalize(original);
      if (actions[action] && !/^(wheel:|signal:|horn:|lamp:flash$)/.test(action)) applyAction(action);
    }
    renderVehicle();
  }

  function closeEditor() {
    if (!editor) return null;
    const snapshot = editor;
    releaseEditorSource();
    editor = null;
    return snapshot;
  }

  function leaveEditor() {
    if (!editor) return;
    pauseMedia();
    const snapshot = closeEditor();
    vehicle = snapshot.vehicle;
    phase = snapshot.phase;
    flashUntil = hornUntil = 0;
    if (snapshot.sourceChanged) {
      restoredTime = snapshot.position;
      loadPracticeMedia();
    } else if (video.readyState) seek(snapshot.position);
    render();
  }

  function restoreCourse() {
    const revision = sourceRevision;
    window.KE3CourseStorage?.getActive().then((saved) => {
      if (saved && sourceRevision === revision && (phase === 'ready' || phase === 'error')) {
        useCustom(saved.course, saved.file);
      }
    }).catch(() => { /* The built-in lesson is still available when device storage is unavailable. */ });
  }

  function pauseTraining() {
    if (editor) {
      pauseMedia();
      return;
    }
    if (phase === 'loading') {
      startWhenLoaded = false;
      phase = 'ready';
    } else if (phase === 'playing' || phase === 'answer') {
      if (phase === 'answer') answerTimeLeft = Math.max(0, answerDeadline - performance.now());
      resumePhase = phase;
      phase = 'paused';
    } else return;
    pauseMedia();
    render();
  }

  function cueHoldsVideo(cue) {
    const nextBoundary = lesson.cues[cueIndex + 1]?.at ?? lessonEnd();
    return cue.by === undefined || cue.at + reactionTime / 1000 >= nextBoundary;
  }

  function openCue(cue) {
    cueOpen = true;
    cueVehicle = { ...vehicle };
    phase = 'answer';
    answerDeadline = performance.now() + reactionTime;
    if (cueHoldsVideo(cue)) {
      pauseMedia();
      seek(cue.at);
    }
    render();
  }

  function checkVideoTime() {
    if (phase === 'answer') {
      const now = performance.now();
      if (now >= answerDeadline) failCue('5 秒内未完成操作。');
      else renderCountdown(now);
      return;
    }
    if (phase !== 'playing') return;
    if (!lesson || !video.readyState || startWhenLoaded) return;
    const cue = getCue();
    const time = video.currentTime;
    const end = lessonEnd();
    if (cue && time >= cue.at) {
      openCue(cue);
      return;
    }
    if (!cue && (time >= end || video.ended)) {
      pauseMedia();
      if (time > end) seek(end);
      phase = 'complete';
      render();
    }
  }

  function failCue(message) {
    pauseMedia();
    failure = message;
    phase = 'wrong';
    errors += 1;
    navigator.vibrate?.(110);
    render();
  }

  function retryCue() {
    const cue = getCue();
    vehicle = { ...cueVehicle, clutch: vehicle.clutch };
    expireSignal(performance.now());
    actionIndex = 0;
    failure = '';
    flashUntil = hornUntil = 0;
    seek(cue.at);
    answerTimeLeft = reactionTime;
    resumeAnswer(cue);
  }

  function resumeAnswer(cue) {
    answerDeadline = performance.now() + answerTimeLeft;
    if (cueHoldsVideo(cue)) {
      phase = 'answer';
      render();
    } else playMedia('answer');
  }

  function normalize(action) {
    const toggles = {
      'door:toggle': vehicle.door ? 'door:close' : 'door:open',
      'belt:toggle': vehicle.belt ? 'belt:release' : 'belt:fasten',
      'engine:toggle': vehicle.engine ? 'engine:stop' : 'engine:start',
      'handbrake:toggle': vehicle.handbrake ? 'handbrake:down' : 'handbrake:up',
      'hazard:toggle': vehicle.hazard ? 'hazard:off' : 'hazard:on',
    };
    return toggles[action] ?? action;
  }

  function applyAction(action, value) {
    const [control, position] = action.split(':');
    switch (control) {
      case 'lamp':
        if (position === 'flash') flashUntil = performance.now() + 450;
        else {
          vehicle.lamp = position;
          if (position === 'off' || position === 'side' || position === 'low') vehicle.baseLamp = position;
        }
        break;
      case 'signal':
        vehicle.signal = position;
        vehicle.signalUntil = performance.now() + signalDuration;
        break;
      case 'gear': vehicle.gear = position; break;
      case 'hazard': vehicle.hazard = position === 'on'; break;
      case 'handbrake': vehicle.handbrake = position === 'up'; break;
      case 'belt': vehicle.belt = position === 'fasten'; break;
      case 'engine': vehicle.engine = position === 'start'; break;
      case 'door': vehicle.door = position === 'open'; break;
      case 'wheel': vehicle.wheel = value ?? ({ left: -45, right: 45, center: 0 }[position]); break;
      case 'clutch': case 'brake': case 'throttle':
        vehicle[control] = value ?? ({ press: 1, half: .5, release: 0 }[position]);
        break;
      case 'horn':
        hornUntil = performance.now() + 300;
        playHorn();
        break;
    }
  }

  function expireSignal(now) {
    if (!vehicle.signalUntil || now < vehicle.signalUntil) return false;
    vehicle.signal = 'center';
    vehicle.signalUntil = 0;
    return true;
  }

  function playHorn() {
    if (video.muted || !window.AudioContext) return;
    try {
      audioContext ??= new AudioContext();
      const end = audioContext.currentTime + .25;
      const volume = audioContext.createGain();
      volume.gain.setValueAtTime(.13, audioContext.currentTime);
      volume.gain.exponentialRampToValueAtTime(.001, end);
      volume.connect(audioContext.destination);
      for (const frequency of [344, 429]) {
        const oscillator = audioContext.createOscillator();
        oscillator.type = 'triangle';
        oscillator.frequency.value = frequency;
        oscillator.connect(volume);
        oscillator.start();
        oscillator.stop(end);
      }
      audioContext.resume().catch(() => {});
    } catch { /* Horn's visual feedback remains available without audio. */ }
  }

  function actionMatches(expected, action, original) {
    if (expected === action || expected === original) return true;
    return expected === 'hazard:toggle' && action.startsWith('hazard:');
  }

  function operate(original, { value, passive = false, silent = false } = {}) {
    const action = normalize(original);
    if (!actions[action]) return;
    const steering = action.startsWith('wheel:');
    if (editor || steering || silent) {
      const wasPressed = !passive || vehicle[action.split(':')[0]] > 0;
      applyAction(action, value);
      renderVehicle();
      if (editor && !steering && !silent && wasPressed) {
        document.dispatchEvent(new CustomEvent('ke3-control', {
          detail: { action, name: actionName(action), time: video.currentTime },
        }));
      }
      return;
    }
    checkVideoTime();
    const expected = getCue()?.actions[actionIndex];
    const freeControl = /^(lamp|signal|clutch):/.test(action);
    // Lifting a touch pedal always releases it, even when a mistake has frozen the lesson.
    if (passive && (phase !== 'answer' || !actionMatches(expected, action, original))) {
      const steps = getCue()?.actions ?? [];
      const lastClutchStep = action === 'clutch:release' && phase === 'answer' && vehicle.clutch > 0 &&
        steps.slice(0, actionIndex).findLast((step) => step.startsWith('clutch:'));
      applyAction(action, value);
      if (lastClutchStep && lastClutchStep !== action && steps.slice(actionIndex + 1).includes(action)) {
        failCue('离合松早了，请按住离合完成当前步骤。');
      } else renderVehicle();
      return;
    }
    if (!freeControl && !['ready', 'answer', 'complete', 'error'].includes(phase)) return;
    if (phase === 'answer' && !actionMatches(expected, action, original)) {
      // A release-only marker can still be performed if the pedal was up at the marker.
      const raisingClutch = (action === 'clutch:press' && expected === 'clutch:half') ||
        (/^clutch:(press|half)$/.test(action) && expected === 'clutch:release');
      if (raisingClutch || (customCourse && /^(brake|throttle):press$/.test(action) && expected === action.replace(':press', ':release'))) {
        applyAction(action, value);
        renderVehicle();
        return;
      }
      if (freeControl) applyAction(action, value);
      failCue(`刚才操作为「${actionName(action)}」。`);
      return;
    }
    applyAction(action, value);
    if (phase !== 'answer') {
      renderVehicle();
      return;
    }
    actionIndex += 1;
    if (actionIndex < getCue().actions.length) {
      render();
      return;
    }
    const wasWaiting = cueHoldsVideo(getCue());
    passed = '操作正确，继续听下一条口令。';
    actionIndex = 0;
    cueIndex += 1;
    cueOpen = false;
    cueVehicle = null;
    if (wasWaiting) playMedia();
    else {
      phase = 'playing';
      render();
      checkVideoTime();
    }
  }

  function primaryAction() {
    switch (phase) {
      case 'ready': startTraining(); break;
      case 'playing': case 'answer': pauseTraining(); break;
      case 'paused':
        if (resumePhase === 'answer') resumeAnswer(getCue());
        else playMedia(resumePhase);
        break;
      case 'wrong': retryCue(); break;
      case 'complete': resetTraining(true); break;
      case 'error':
        if (!hasVideoSource()) {
          element('course-action')?.click();
          break;
        }
        sourceFailure = '';
        video.load();
        resetTraining(true);
        break;
    }
  }

  function suppressPointerClick(event) {
    const { pointerId, clientX, clientY } = event;
    const pointer = { pointerId, clientX, clientY };
    handledPointers.set(pointerId, pointer);
    setTimeout(() => {
      if (handledPointers.get(pointerId) === pointer) handledPointers.delete(pointerId);
    }, 500);
  }

  function bindPointerClickGuard() {
    document.addEventListener('pointerdown', (event) => handledPointers.delete(event.pointerId), true);
    document.addEventListener('click', (event) => {
      if (!event.isTrusted || !handledPointers.size) return;
      let pointer = handledPointers.get(event.pointerId);
      if (!pointer && !('pointerId' in event) && event.detail > 0) {
        pointer = [...handledPointers.values()].find(({ clientX, clientY }) =>
          Math.abs(clientX - event.clientX) < 2 && Math.abs(clientY - event.clientY) < 2);
      }
      if (!pointer) return;
      handledPointers.delete(pointer.pointerId);
      // Recording can move the cockpit before the browser synthesizes a click under the pointer.
      event.preventDefault();
      event.stopImmediatePropagation();
    }, true);
  }

  function listenDrag(target, handlers, includeButtons = false) {
    if (!target) return;
    let pointer = null;
    target.addEventListener('pointerdown', (event) => {
      const nestedButton = event.target.closest('button');
      if (event.button !== 0 || pointer !== null || (!includeButtons && nestedButton && nestedButton !== target)) return;
      pointer = event.pointerId;
      // Keep the original hit target so a tap on a button's icon stays a native click.
      event.target.setPointerCapture(pointer);
      handlers.start(event);
    });
    target.addEventListener('pointermove', (event) => {
      if (pointer === event.pointerId) handlers.move?.(event);
    });
    const finish = (event, canceled) => {
      if (pointer !== event.pointerId) return;
      pointer = null;
      handlers.end(event, canceled);
    };
    target.addEventListener('pointerup', (event) => finish(event, false));
    target.addEventListener('pointercancel', (event) => finish(event, true));
    target.addEventListener('lostpointercapture', (event) => finish(event, true));
  }

  function bindPedals() {
    for (const pedal of pedals) {
      const name = pedal.dataset.pedal;
      let start;
      let position;
      listenDrag(pedal, {
        start: (event) => {
          start = event.clientY;
          position = 'press';
          operate(`${name}:press`);
        },
        move: name === 'clutch' ? (event) => {
          const next = start - event.clientY >= 18 ? 'half' : 'press';
          if (position === next) return;
          position = next;
          operate(`clutch:${position}`);
        } : undefined,
        end: (event, canceled) => {
          if (!canceled) suppressPointerClick(event);
          operate(`${name}:release`, { passive: true, silent: canceled });
        },
      });
      pedal.addEventListener('click', (event) => {
        if (event.detail === 0) operate(`${name}:${vehicle[name] ? 'release' : 'press'}`);
      });
    }
  }

  function bindWheel() {
    let start;
    let angle;
    let previous;
    let useRotation;
    let moved;
    const polar = (event) => Math.atan2(event.clientY - start.y, event.clientX - start.x) * 180 / Math.PI;
    listenDrag(wheel, {
      start: (event) => {
        const box = wheel.getBoundingClientRect();
        start = { x: box.left + box.width / 2, y: box.top + box.height / 2, from: event.clientX, size: box.width };
        previous = polar(event);
        angle = vehicle.wheel;
        moved = false;
        useRotation = Math.hypot(event.clientX - start.x, event.clientY - start.y) > box.width * .18;
      },
      move: (event) => {
        const next = polar(event);
        const change = (next - previous + 540) % 360 - 180;
        const total = (event.clientX - start.from) / Math.max(80, start.size) * 180;
        if (!moved && (useRotation ? Math.abs(change) : Math.abs(total)) < 5) return;
        moved = true;
        angle = Math.max(-135, Math.min(135, useRotation ? angle + change : vehicle.wheel + total));
        previous = next;
        drawWheel(angle);
      },
      end: (_event, canceled) => {
        if (!canceled && moved) {
          const position = Math.abs(angle) < 12 ? 'center' : angle < vehicle.wheel ? 'left' : 'right';
          operate(`wheel:${position}`, { value: position === 'center' ? 0 : angle });
        } else if (!canceled) operate('wheel:center');
        drawWheel(vehicle.wheel);
      },
    });
    wheel?.addEventListener('click', (event) => {
      if (event.detail === 0 && !event.target.closest('button')) operate('wheel:center');
    });
  }

  function bindStalk() {
    const stalk = document.querySelector('[data-stalk]');
    let start;
    listenDrag(stalk, {
      start: (event) => { start = event.clientY; },
      end: (event, canceled) => {
        const delta = event.clientY - start;
        if (!canceled && Math.abs(delta) > 9) {
          suppressPointerClick(event);
          operate(delta > 0 ? 'signal:left' : 'signal:right');
        }
      },
    }, true);
  }

  function bindShifter() {
    const gate = document.querySelector('.gear-gate');
    if (!gate) return;
    let origin;
    let selection;
    let dragged;
    const findPosition = (event) => document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-action^="gear:"]');
    listenDrag(gate, {
      start: (event) => {
        origin = { x: event.clientX, y: event.clientY };
        dragged = false;
      },
      move: (event) => {
        if (!dragged && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) < 8) return;
        dragged = true;
        const next = findPosition(event);
        selection?.classList.remove('is-targeting');
        selection = next && gate.contains(next) ? next : null;
        selection?.classList.add('is-targeting');
      },
      end: (event, canceled) => {
        const destination = dragged && !canceled ? findPosition(event) : null;
        if (dragged && !canceled) suppressPointerClick(event);
        if (destination && gate.contains(destination)) operate(destination.dataset.action);
        selection?.classList.remove('is-targeting');
        selection = null;
      },
    }, true);
  }

  function bindHandbrake() {
    const handbrake = document.querySelector('[data-action="handbrake:toggle"]');
    let start;
    listenDrag(handbrake, {
      start: (event) => { start = event.clientY; },
      end: (event, canceled) => {
        const delta = event.clientY - start;
        if (!canceled && Math.abs(delta) > 12) {
          suppressPointerClick(event);
          operate(`handbrake:${delta < 0 ? 'up' : 'down'}`);
        }
      },
    });
  }

  function bindKeyboard() {
    const press = {
      KeyA: 'wheel:left', KeyD: 'wheel:right', KeyW: 'wheel:center',
      KeyZ: 'signal:left', KeyC: 'signal:right',
      KeyQ: 'clutch:press', KeyF: 'clutch:half', KeyE: 'clutch:release',
      KeyS: 'brake:press', KeyG: 'throttle:press', KeyH: 'handbrake:toggle',
      KeyI: 'engine:toggle', KeyB: 'belt:toggle', KeyL: 'lamp:low', KeyV: 'lamp:flash',
      KeyN: 'gear:N', KeyR: 'gear:R', Digit1: 'gear:1', Digit2: 'gear:2',
      Digit3: 'gear:3', Digit4: 'gear:4', Digit5: 'gear:5',
    };
    const release = { KeyQ: 'clutch:release', KeyF: 'clutch:release', KeyS: 'brake:release', KeyG: 'throttle:release' };
    const held = new Set();
    const clear = (key, silent = false) => {
      if (!held.delete(key)) return;
      const clutchKey = release[key] === 'clutch:release';
      const remaining = clutchKey && (held.has('KeyF') ? press.KeyF : held.has('KeyQ') ? press.KeyQ : null);
      operate(remaining || release[key], { passive: true, silent });
    };
    document.addEventListener('keydown', (event) => {
      if (!press[event.code] || event.repeat || event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest('input, select, textarea, [contenteditable]') || document.querySelector('dialog[open]')) return;
      event.preventDefault();
      if (release[event.code]) held.add(event.code);
      operate(press[event.code]);
    });
    document.addEventListener('keyup', (event) => clear(event.code));
    window.addEventListener('blur', () => held.forEach((key) => clear(key, true)));
  }

  function bindLesson() {
    element('primary-action').addEventListener('click', primaryAction);
    element('restart-action')?.addEventListener('click', () => resetTraining());
    const mute = element('mute-action');
    mute?.addEventListener('click', () => {
      video.muted = !video.muted;
      mute.setAttribute('aria-pressed', String(video.muted));
      mute.setAttribute('aria-label', video.muted ? '恢复原片声音' : '关闭原片声音');
      mute.title = mute.getAttribute('aria-label');
    });
    const help = element('help-dialog');
    element('help-action')?.addEventListener('click', () => {
      pauseTraining();
      help?.showModal();
    });
    element('help-close')?.addEventListener('click', () => help?.close());
    video.addEventListener('loadedmetadata', () => {
      if (editor) { renderTimeline(); return; }
      if (!hasVideoSource() || !video.readyState) return;
      if (customCourse && (!Number.isFinite(video.duration) || Math.abs(video.duration - customCourse.duration) > .75 ||
          customCourse.cues.at(-1)?.at >= video.duration)) {
        mediaError('视频时长与踩点记录不匹配。请在顶部「踩点」中选择原视频或重新踩点。');
        return;
      }
      if (!customCourse && builtInLesson && Math.abs(video.duration - builtInLesson.duration) > .75) {
        mediaError('视频时长与内置口令不匹配。请在顶部「踩点」中选择《驾考科目三.MP4》，或为其他视频设置新踩点。');
        return;
      }
      if (customCourse) lesson.end = video.duration;
      if (startWhenLoaded) {
        startWhenLoaded = false;
        seek(lessonStart());
        if (phase === 'loading') phase = 'playing';
        render();
      } else if (restoredTime !== null) {
        seek(restoredTime);
        restoredTime = null;
      } else if (phase === 'ready') seek(lessonStart());
      renderTimeline();
    });
    video.addEventListener('timeupdate', () => { renderTimeline(); checkVideoTime(); });
    video.addEventListener('ended', checkVideoTime);
    video.addEventListener('error', () => {
      if (!editor && video.error && hasVideoSource()) mediaError(mediaErrorMessage());
    });
  }

  function tickMotion(dt) {
    if (phase === 'paused' || phase === 'wrong') return;
    const { engine, handbrake, gear, clutch, brake, throttle, speed, rpm } = vehicle;
    const drive = engine && !handbrake && gear !== 'N' ? 1 - clutch : 0;
    const braking = handbrake ? 1 : brake;
    const target = (gearSpeedLimits[gear] || 0) * (.16 + throttle * .84) * drive;
    const traction = target > speed || (drive > 0 && throttle > 0) ? (target - speed) * (.4 + throttle * .8) : -.22;
    const nextSpeed = Math.max(0, speed + (traction * (1 - braking) - braking * (8 + speed * 2)) * dt);
    const nextRpm = engine ? Math.max(820, 820 + throttle * 3400 + nextSpeed * 19 * drive) : 0;
    vehicle.speed = nextSpeed < .06 ? 0 : nextSpeed;
    vehicle.rpm += (nextRpm - rpm) * Math.min(1, dt * 7);
    renderMotion();
  }

  let lastFrame = performance.now();
  function frame(now) {
    checkVideoTime();
    const transientEnded = (until) => until > lastFrame && until <= now;
    if (expireSignal(now) || transientEnded(flashUntil) || transientEnded(hornUntil)) renderVehicle();
    tickMotion(Math.min(.05, (now - lastFrame) / 1000));
    lastFrame = now;
    requestAnimationFrame(frame);
  }

  controlButtons.forEach((button) => {
    if (button === wheel || button.matches('[data-pedal], [data-stalk]')) return;
    button.addEventListener('click', () => operate(button.dataset.action));
  });
  bindKeyboard();
  bindPointerClickGuard();
  bindPedals();
  bindWheel();
  bindStalk();
  bindShifter();
  bindHandbrake();
  bindLesson();
  sim.dataset.source = 'builtin';
  if (lesson) resetTraining();
  else render();
  window.KE3Player = Object.freeze({
    actions: Object.freeze(Object.fromEntries(Object.entries(actions).filter(([action]) => !action.startsWith('wheel:')))),
    video, getCurrent: getCurrentCourse, useCustom, useBuiltin, pause: pauseTraining,
    enterEditor, loadEditorVideo, clearEditorVideo, leaveEditor, resetEditorVehicle,
    suppressPointerClick,
  });
  restoreCourse();
  requestAnimationFrame(frame);
})();
