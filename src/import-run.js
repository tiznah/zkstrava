import FitParser from 'fit-file-parser';

export const MAX_FILE_BYTES = 20 * 1024 * 1024;
export const MAX_DISTANCE_METERS = 1_000_000;
const SOURCE = 'Imported file — origin unverified';
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/;
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/i;

function fail(message) {
  throw new Error(message);
}

function number(value, description) {
  if (typeof value === 'string') {
    value = value.trim();
    if (!DECIMAL.test(value)) fail(`Invalid ${description} in this file.`);
    value = Number(value);
  }
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    fail(`Invalid ${description} in this file.`);
  }
  return value;
}

function result(distance, duration, format) {
  distance = number(distance, 'distance');
  if (distance < 1 || distance > MAX_DISTANCE_METERS) {
    fail('Run distance must be between 1 and 1,000,000 meters.');
  }
  if (duration !== null) {
    duration = number(duration, 'duration');
    if (duration < 0 || !Number.isSafeInteger(Math.floor(duration))) {
      fail('Invalid duration in this file.');
    }
    duration = Math.floor(duration);
  }
  // Round down before proving: fractional meters can never satisfy a larger claim.
  // Return only this summary; coordinates, dates, names, and device IDs stay local.
  return { distanceMeters: Math.floor(distance), durationSeconds: duration, format, source: SOURCE };
}

function localName(element) {
  return element.localName || element.nodeName.split(':').at(-1);
}

function children(element, name) {
  return Array.from(element.childNodes || []).filter(
    (child) => child.nodeType === 1 && localName(child) === name,
  );
}

function descendants(element, name) {
  return Array.from(element.getElementsByTagName('*')).filter((child) => localName(child) === name);
}

function optionalText(element, name) {
  const matches = children(element, name);
  if (matches.length > 1) fail(`Ambiguous ${name} in this file.`);
  return matches.length ? matches[0].textContent.trim() : null;
}

function requiredNumber(element, name, description) {
  const value = optionalText(element, name);
  if (value === null) fail(`Missing ${description} in this file.`);
  return number(value, description);
}

function requireRunning(sport) {
  if (sport !== undefined && sport !== null && sport !== '' && sport !== 'running') {
    fail('Choose a running activity. Other sports are not supported.');
  }
}

function parseTcx(document) {
  if (localName(document.documentElement) !== 'TrainingCenterDatabase') fail('This is not a TCX activity file.');
  const activities = descendants(document.documentElement, 'Activity');
  if (activities.length !== 1) fail('Choose a TCX file containing exactly one activity.');
  const activity = activities[0];
  requireRunning((activity.getAttribute('Sport') || '').toLowerCase());
  const laps = children(activity, 'Lap');
  if (!laps.length) fail('This TCX file has no lap distance summaries.');
  let distance = 0;
  let duration = 0;
  let completeDuration = true;
  // Each lap is counted once. Trackpoint distance fields are cumulative and are
  // deliberately not added, avoiding double-counting Garmin exports.
  for (const lap of laps) {
    const lapDistance = requiredNumber(lap, 'DistanceMeters', 'lap distance');
    if (lapDistance < 0) fail('Invalid lap distance in this file.');
    distance += lapDistance;
    const lapDuration = optionalText(lap, 'TotalTimeSeconds');
    if (lapDuration === null) completeDuration = false;
    else {
      const seconds = number(lapDuration, 'lap duration');
      if (seconds < 0) fail('Invalid lap duration in this file.');
      duration += seconds;
    }
  }
  return result(distance, completeDuration ? duration : null, 'TCX');
}

function radians(value) {
  return value * Math.PI / 180;
}

function haversine(a, b) {
  const deltaLatitude = radians(b.latitude - a.latitude);
  const deltaLongitude = radians(b.longitude - a.longitude);
  const square = Math.sin(deltaLatitude / 2) ** 2
    + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(deltaLongitude / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(Math.min(1, square)), Math.sqrt(Math.max(0, 1 - square)));
}

function parseGpx(document) {
  if (localName(document.documentElement) !== 'gpx') fail('This is not a GPX track file.');
  const tracks = children(document.documentElement, 'trk');
  if (tracks.length !== 1) fail('Choose a GPX file containing exactly one track.');
  const segments = children(tracks[0], 'trkseg');
  if (!segments.length) fail('This GPX file has no track segments.');
  let distance = 0;
  let pointCount = 0;
  let firstTime = null;
  let lastTime = null;
  let completeTime = true;
  for (const segment of segments) {
    let previous = null;
    for (const point of children(segment, 'trkpt')) {
      const latitude = number(point.getAttribute('lat'), 'latitude');
      const longitude = number(point.getAttribute('lon'), 'longitude');
      if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) fail('Invalid coordinates in this GPX file.');
      const current = { latitude, longitude };
      if (previous) distance += haversine(previous, current);
      previous = current;
      pointCount += 1;
      const timeText = optionalText(point, 'time');
      if (timeText === null) completeTime = false;
      else {
        const time = ISO_TIME.test(timeText) ? Date.parse(timeText) : NaN;
        if (!Number.isFinite(time) || (lastTime !== null && time < lastTime)) {
          fail('Invalid or out-of-order timestamps in this GPX file.');
        }
        if (firstTime === null) firstTime = time;
        lastTime = time;
      }
    }
    // Never add a straight line across a recording gap between track segments.
  }
  if (pointCount < 2) fail('This GPX file needs at least two track points.');
  const duration = completeTime && firstTime !== null ? (lastTime - firstTime) / 1000 : null;
  return result(distance, duration, 'GPX');
}

/** Parse XML with the browser's strict XML parser. The override supports Node tests. */
export function parseRunXml(text, format, DOMParserClass = globalThis.DOMParser) {
  if (typeof text !== 'string' || !text.trim()) fail('The selected file is empty.');
  if (text.length > MAX_FILE_BYTES) fail('Choose a file smaller than 20 MB.');
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text)) fail('XML document types and entities are not supported.');
  if (typeof DOMParserClass !== 'function') fail('This browser does not support XML activity imports.');
  let document;
  try {
    document = new DOMParserClass().parseFromString(text, 'application/xml');
  } catch {
    fail('The selected XML file is malformed.');
  }
  if (!document?.documentElement || localName(document.documentElement) === 'parsererror'
    || descendants(document.documentElement, 'parsererror').length) {
    fail('The selected XML file is malformed.');
  }
  if (format === 'TCX') return parseTcx(document);
  if (format === 'GPX') return parseGpx(document);
  fail('Choose a FIT, TCX, or GPX activity file.');
}

export function parseRunFit(arrayBuffer) {
  if (!(arrayBuffer instanceof ArrayBuffer) || !arrayBuffer.byteLength) fail('The selected FIT file is empty.');
  if (arrayBuffer.byteLength > MAX_FILE_BYTES) fail('Choose a file smaller than 20 MB.');
  let decoded;
  try {
    // Both options matter: force:false checks header/file CRCs, while strict:true
    // rejects incomplete records, concatenated files, and trailing bytes.
    const parser = new FitParser({ force: false, strict: true, mode: 'list', lengthUnit: 'm' });
    parser.parse(arrayBuffer, (error, data) => {
      if (error || !data) fail('Invalid FIT file.');
      decoded = data;
    });
    if (!decoded) fail('Invalid FIT file.');
  } catch {
    fail('The selected FIT file is malformed or failed its integrity check.');
  }
  const fileIds = decoded.file_ids || [];
  if (fileIds.some((fileId) => fileId.type !== undefined && fileId.type !== 'activity')) {
    fail('Choose a FIT activity file.');
  }
  const sessions = decoded.sessions || [];
  if (sessions.length !== 1 || (decoded.messages?.activity || []).some((activity) => activity.num_sessions > 1)) {
    fail('Choose a FIT file containing exactly one activity session.');
  }
  const session = sessions[0];
  requireRunning(session.sport);
  const duration = session.total_timer_time ?? session.total_elapsed_time ?? null;
  return result(session.total_distance, duration, 'FIT');
}

/** Reads a user-selected file in memory only; no upload, persistence, or telemetry. */
export async function parseRunFile(file) {
  if (!file || typeof file.name !== 'string' || typeof file.size !== 'number'
    || !Number.isFinite(file.size) || file.size < 0) fail('Choose an activity file.');
  if (!file.size) fail('The selected file is empty.');
  if (file.size > MAX_FILE_BYTES) fail('Choose a file smaller than 20 MB.');
  const extension = file.name.split('.').at(-1).toUpperCase();
  if (extension === 'FIT') return parseRunFit(await file.arrayBuffer());
  if (extension === 'TCX' || extension === 'GPX') return parseRunXml(await file.text(), extension);
  fail('Choose a FIT, TCX, or GPX activity file.');
}
