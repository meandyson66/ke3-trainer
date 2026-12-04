(() => {
  'use strict';

  const sheetFormat = 'ke3-cue-sheet';
  const magic = new TextEncoder().encode('KE3COURSE1\n');
  const prefixLength = magic.length + 4;
  const maxMetadata = 4 * 1024 * 1024;
  const durationTolerance = .75;
  const booleanState = ['engine', 'belt', 'handbrake', 'door'];
  const gears = ['N', '1', '2', '3', '4', '5', 'R'];
  const retiredActions = new Set([
    'wheel:left', 'wheel:right', 'wheel:center', 'signal:center',
    'look:left', 'look:right', 'look:rear', 'mirror:adjust',
  ]);
  const retiredPrompt = /方向盘|打方向|回正方向|转动方向|后视镜|转向(?:灯|拨杆).*回[位正]|关闭(?:左|右)?转向灯/;
  const allowedActions = new Set([
    'lamp:off', 'lamp:side', 'lamp:low', 'lamp:high', 'lamp:flash',
    'hazard:toggle', 'hazard:on', 'hazard:off',
    'signal:left', 'signal:right',
    'clutch:press', 'clutch:half', 'clutch:release', 'brake:press', 'brake:release',
    'throttle:press', 'throttle:release', 'handbrake:up', 'handbrake:down',
    'belt:fasten', 'belt:release',
    'engine:start', 'engine:stop', 'horn:press',
    'door:open', 'door:close', 'car:inspect', 'seat:adjust',
    ...gears.map((gear) => `gear:${gear}`),
  ]);

  const sessionCourses = new Map();
  const removedCourses = new Set();
  let sessionActive;
  let database;

  function cleanText(value, limit, field, required = true) {
    const clean = typeof value === 'string' ? value.trim() : '';
    if ((required && !clean) || clean.length > limit) {
      throw new Error(required ? `${field}须填写 1–${limit} 字。` : `${field}最多填写 ${limit} 字。`);
    }
    return clean;
  }

  function validate(course) {
    if (!course || typeof course !== 'object') throw new Error('课程资料格式有误。');
    const id = cleanText(course.id, 120, '课程编号');
    const title = cleanText(course.title, 80, '课程名称');
    const { duration } = course;
    if (!Number.isFinite(duration) || duration <= 0) throw new Error('课程缺少有效的视频时长。');

    const sourceInfo = course.source;
    if (!sourceInfo || !Number.isSafeInteger(sourceInfo.size) || sourceInfo.size <= 0) {
      throw new Error('课程缺少原始视频资料，请先选择视频。');
    }
    const source = { name: cleanText(sourceInfo.name, 255, '视频文件名'), size: sourceInfo.size };
    if (typeof sourceInfo.type === 'string' && /^[\w.+-]+\/[\w.+-]+$/.test(sourceInfo.type)) {
      source.type = sourceInfo.type.toLowerCase();
    }
    if (sourceInfo.fingerprint !== undefined) {
      if (!/^v1:[a-f\d]{16}$/.test(sourceInfo.fingerprint)) throw new Error('课程的视频指纹格式有误。');
      source.fingerprint = sourceInfo.fingerprint;
    }

    const initial = {};
    for (const key of booleanState) {
      if (typeof course.initial?.[key] === 'boolean') initial[key] = course.initial[key];
    }
    if (gears.includes(course.initial?.gear)) initial.gear = course.initial.gear;

    if (!Array.isArray(course.cues) || course.cues.length > 1000) {
      throw new Error('每套课程最多有 1000 个操作点。');
    }
    const cues = course.cues.map((cue, index) => {
      const label = `第 ${index + 1} 个操作点`;
      if (!cue || !Number.isFinite(cue.at) || cue.at < 0 || cue.at >= duration) {
        throw new Error(`${label}的时间须在原片结束之前。`);
      }
      const cueActions = Array.isArray(cue.actions) && cue.actions.map((action) => action === 'lamp:fog' ? 'lamp:low' : action);
      if (!cueActions || !cueActions.length || cueActions.length > 32 ||
          cueActions.some((action) => !allowedActions.has(action) && !retiredActions.has(action))) {
        throw new Error(`${label}须包含 1–32 个驾驶舱支持的动作。`);
      }
      const migratedFog = cue.actions.includes('lamp:fog');
      const prompt = cleanText(cue.prompt, 100, `${label}的口令`);
      const hint = cleanText(cue.hint, 300, `${label}的提示`, false);
      const actions = cueActions.filter((action) => !retiredActions.has(action));
      if (!actions.length) return null;
      const changed = actions.length !== cue.actions.length;
      const result = { at: cue.at, prompt: changed && retiredPrompt.test(prompt) ? '按原声口令操作' : prompt, actions };
      if (hint && !(changed && retiredPrompt.test(hint))) result.hint = hint;
      if (migratedFog) {
        result.prompt = result.prompt.replaceAll('雾灯', '近光灯').slice(0, 100);
        if (result.hint) result.hint = result.hint.replaceAll('雾灯', '近光灯').slice(0, 300);
      }
      if (cue.by !== undefined) {
        if (!Number.isFinite(cue.by) || cue.by <= cue.at || cue.by > duration) {
          throw new Error(`${label}的答题截止时间须晚于踩点时间，且在原片时长以内。`);
        }
        result.by = cue.by;
      }
      return result;
    }).filter(Boolean).sort((first, second) => first.at - second.at);

    for (let index = 1; index < cues.length; index += 1) {
      const previous = cues[index - 1];
      const current = cues[index];
      if (previous.at === current.at) throw new Error('两个操作点的时间相同。可在同一点追加多个动作。');
      if (previous.by > current.at) throw new Error('两个操作点的答题时段重叠，请调整时间。');
    }
    return { id, title, duration, source, initial, cues };
  }

  function sourceFor(file) {
    return { name: file.name || '练习视频.mp4', size: file.size, type: file.type || '' };
  }

  async function identify(file) {
    const source = sourceFor(file);
    // Sample separated parts of a large video without copying the whole file into memory.
    const sampleLength = Math.min(32 * 1024, file.size);
    const lastOffset = file.size - sampleLength;
    const offsets = new Set([0, Math.floor(lastOffset / 2), lastOffset]);
    let first = 2166136261;
    let second = 0x9e3779b9;
    for (const start of offsets) {
      const bytes = new Uint8Array(await file.slice(start, start + sampleLength).arrayBuffer());
      for (const byte of bytes) {
        first = Math.imul(first ^ byte, 16777619);
        second = Math.imul(second + byte, 2246822519) ^ (second >>> 13);
      }
    }
    const hex = (value) => (value >>> 0).toString(16).padStart(8, '0');
    return { ...source, fingerprint: `v1:${hex(first)}${hex(second)}` };
  }

  function matchesDuration(course, duration) {
    return Number.isFinite(duration) && Math.abs(course.duration - duration) <= durationTolerance;
  }

  function matches(course, file, duration) {
    return !!file && !!course?.source && course.source.size === file.size &&
      course.source.name === sourceFor(file).name && matchesDuration(course, duration);
  }

  async function verifySource(course, file, duration) {
    if (!file || !course?.source || course.source.size !== file.size || !matchesDuration(course, duration)) return false;
    if (!course.source.fingerprint) return matches(course, file, duration);
    const actual = await identify(file);
    return course.source.fingerprint === actual.fingerprint;
  }

  async function withMatchingFile(draft, file) {
    const course = validate(draft);
    if (!(file instanceof Blob) || course.source.size !== file.size) throw new Error('请先选择与课程相符的原始视频。');
    const actual = await identify(file);
    const matchesFile = course.source.fingerprint ? course.source.fingerprint === actual.fingerprint :
      (course.source.name === actual.name);
    if (!matchesFile) throw new Error('这个视频与课程的踩点记录不匹配。');
    return { ...course, source: { ...actual, type: actual.type || course.source.type || 'video/mp4' } };
  }

  function encode(course) {
    return JSON.stringify({ format: sheetFormat, version: 1, course: validate(course) }, null, 2);
  }

  function decode(text) {
    if (typeof text !== 'string' || text.length > maxMetadata) throw new Error('踩点资料过大或格式有误。');
    let data;
    try { data = JSON.parse(text); }
    catch { throw new Error('无法读取踩点资料，请选择导出的 JSON 文件。'); }
    if (data?.format !== sheetFormat || data.version !== 1) throw new Error('这份踩点资料的格式不受支持。');
    return validate(data.course);
  }

  async function pack(draft, file) {
    const course = await withMatchingFile(draft, file);
    const metadata = new TextEncoder().encode(encode(course));
    if (metadata.length > maxMetadata) throw new Error('踩点资料过大，无法打包。');
    const prefix = new Uint8Array(prefixLength);
    prefix.set(magic);
    new DataView(prefix.buffer).setUint32(magic.length, metadata.length, true);
    return new Blob([prefix, metadata, file], { type: 'application/octet-stream' });
  }

  async function unpack(blob) {
    if (!(blob instanceof Blob) || blob.size <= prefixLength) throw new Error('这不是完整的科目三练习包。');
    const prefix = new Uint8Array(await blob.slice(0, prefixLength).arrayBuffer());
    if (magic.some((byte, index) => byte !== prefix[index])) throw new Error('这不是受支持的 .ke3 练习包。');
    const metadataLength = new DataView(prefix.buffer).getUint32(magic.length, true);
    const mediaStart = prefixLength + metadataLength;
    if (!metadataLength || metadataLength > maxMetadata || mediaStart >= blob.size) throw new Error('练习包资料不完整。');
    const course = decode(await blob.slice(prefixLength, mediaStart).text());
    if (blob.size - mediaStart !== course.source.size) throw new Error('练习包里的视频大小与踩点资料不一致。');
    const type = course.source.type || 'video/mp4';
    const file = new File([blob.slice(mediaStart)], course.source.name, { type });
    if (!await verifySource(course, file, course.duration)) throw new Error('练习包里的视频与踩点资料不匹配。');
    return { course, file };
  }

  function openDatabase() {
    if (database) return database;
    database = new Promise((resolve) => {
      let request;
      try { request = window.indexedDB.open('ke3-courses', 1); }
      catch { resolve(null); return; }
      let blocked = false;
      request.onupgradeneeded = () => {
        request.result.createObjectStore('courses', { keyPath: 'course.id' });
        request.result.createObjectStore('videos');
        request.result.createObjectStore('settings');
      };
      request.onsuccess = () => {
        const opened = request.result;
        if (blocked) { opened.close(); return; }
        opened.onversionchange = () => { opened.close(); database = null; };
        resolve(opened);
      };
      request.onerror = () => resolve(null);
      request.onblocked = () => { blocked = true; resolve(null); };
    });
    return database;
  }

  async function useDatabase(stores, mode, operation) {
    const opened = await openDatabase();
    if (!opened) return null;
    try {
      return await new Promise((resolve, reject) => {
        const transaction = opened.transaction(stores, mode);
        transaction.onabort = () => reject(transaction.error);
        try {
          const result = operation(transaction);
          transaction.oncomplete = () => {
            try { resolve(result()); }
            catch (error) { reject(error); }
          };
        } catch (error) {
          transaction.abort();
          reject(error);
        }
      });
    } catch {
      return null;
    }
  }

  // Older courses store their video directly under the course ID.
  const videoKeyFor = (record) => record.videoKey ?? record.course.id;

  async function storedCourses() {
    return await useDatabase(['courses'], 'readonly', (transaction) => {
      const request = transaction.objectStore('courses').getAll();
      return () => request.result;
    }) ?? [];
  }

  async function sameVideo(first, second) {
    if (!second || first.size !== second.size) return false;
    const chunkSize = 2 * 1024 * 1024;
    for (let offset = 0; offset < first.size; offset += chunkSize) {
      const chunks = await Promise.all([first, second].map((file) =>
        file.slice(offset, offset + chunkSize).arrayBuffer()));
      const [left, right] = chunks.map((chunk) => new Uint8Array(chunk));
      if (!left.every((byte, index) => byte === right[index])) return false;
    }
    return true;
  }

  async function reusableVideoKey(course, file) {
    const records = await storedCourses();
    const candidates = records.filter(({ course: saved }) =>
      saved.source?.size === course.source.size && saved.source.fingerprint === course.source.fingerprint);
    for (const key of new Set(candidates.map(videoKeyFor))) {
      const stored = await useDatabase(['videos'], 'readonly', (transaction) => {
        const request = transaction.objectStore('videos').get(key);
        return () => request.result;
      });
      if (await sameVideo(file, stored)) return key;
    }
    return null;
  }

  function deleteUnusedVideo(courses, videos, key) {
    const request = courses.getAll();
    request.onsuccess = () => {
      if (!request.result.some((record) => videoKeyFor(record) === key)) videos.delete(key);
    };
  }

  async function get(id) {
    if (removedCourses.has(id)) return null;
    const cached = sessionCourses.get(id);
    if (cached) return { course: cached.course, file: cached.file, persisted: false };
    return useDatabase(['courses', 'videos'], 'readonly', (transaction) => {
      const record = transaction.objectStore('courses').get(id);
      let video;
      record.onsuccess = () => {
        if (record.result) video = transaction.objectStore('videos').get(videoKeyFor(record.result));
      };
      return () => {
        if (!record.result) return null;
        const course = validate(record.result.course);
        const stored = video?.result;
        const file = stored && (stored.name === course.source.name ? stored :
          new File([stored], course.source.name, { type: course.source.type || stored.type }));
        return { course, file: file ?? null, persisted: true };
      };
    });
  }

  async function list() {
    const disk = await storedCourses();
    const merged = new Map(disk.map((entry) => [entry.course.id, entry]));
    for (const id of removedCourses) merged.delete(id);
    for (const [id, entry] of sessionCourses) merged.set(id, entry);
    return [...merged.values()].sort((first, second) => second.updatedAt - first.updatedAt).map((entry) => entry.course);
  }

  async function activeId() {
    if (sessionActive !== undefined) return sessionActive;
    return useDatabase(['settings'], 'readonly', (transaction) => {
      const request = transaction.objectStore('settings').get('active');
      return () => request.result ?? null;
    });
  }

  async function getActive() {
    const id = await activeId();
    return id ? get(id) : null;
  }

  async function setActive(id) {
    if (id && sessionCourses.has(id)) {
      sessionActive = id;
      return false;
    }
    const persisted = !!await useDatabase(['settings'], 'readwrite', (transaction) => {
      const settings = transaction.objectStore('settings');
      if (id) settings.put(id, 'active');
      else settings.delete('active');
      return () => true;
    });
    sessionActive = persisted ? undefined : (id ?? null);
    return persisted;
  }

  async function save(draft, file) {
    const course = await withMatchingFile(draft, file);
    const { id } = course;
    const reusedKey = await reusableVideoKey(course, file).catch(() => null);
    const videoKey = reusedKey ?? `video:${globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`}`;
    const record = { course, videoKey, updatedAt: Date.now() };
    const persisted = !!await useDatabase(['courses', 'videos', 'settings'], 'readwrite', (transaction) => {
      const courses = transaction.objectStore('courses');
      const videos = transaction.objectStore('videos');
      const previous = courses.get(id);
      const existingVideo = videos.getKey(videoKey);
      existingVideo.onsuccess = () => {
        if (existingVideo.result === undefined) videos.put(file, videoKey);
      };
      courses.put(record);
      previous.onsuccess = () => {
        if (!previous.result) return;
        const previousKey = videoKeyFor(previous.result);
        if (previousKey !== videoKey) deleteUnusedVideo(courses, videos, previousKey);
      };
      transaction.objectStore('settings').put(id, 'active');
      return () => true;
    });
    removedCourses.delete(id);
    if (persisted) sessionCourses.delete(id);
    else sessionCourses.set(id, { ...record, file });
    sessionActive = persisted ? undefined : id;
    return { course, file, persisted };
  }

  async function remove(id) {
    if (await activeId() === id) sessionActive = null;
    sessionCourses.delete(id);
    const persisted = !!await useDatabase(['courses', 'videos', 'settings'], 'readwrite', (transaction) => {
      const courses = transaction.objectStore('courses');
      const videos = transaction.objectStore('videos');
      const previous = courses.get(id);
      courses.delete(id);
      previous.onsuccess = () => {
        if (previous.result) deleteUnusedVideo(courses, videos, videoKeyFor(previous.result));
      };
      const settings = transaction.objectStore('settings');
      const active = settings.get('active');
      active.onsuccess = () => { if (active.result === id) settings.delete('active'); };
      return () => true;
    });
    if (persisted) removedCourses.delete(id);
    else removedCourses.add(id);
    return persisted;
  }

  window.KE3CourseStorage = {
    validate, sourceFor, identify, matches, verifySource, encode, decode, pack, unpack,
    get, list, getActive, setActive, save, remove,
  };
})();
