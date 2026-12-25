import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Encoder, Profile } from '@garmin/fitsdk';
import { DOMParser } from '@xmldom/xmldom';
import { MAX_FILE_BYTES, parseRunFile, parseRunFit, parseRunXml } from '../src/import-run.js';

class StrictDOMParser extends DOMParser {
  constructor() {
    super({ onError() { throw new Error('Malformed XML'); } });
  }
}

const xml = (text, format = 'TCX') => parseRunXml(text, format, StrictDOMParser);
const lap = (distance, duration = '60') => `<Lap><DistanceMeters>${distance}</DistanceMeters>${duration === null ? '' : `<TotalTimeSeconds>${duration}</TotalTimeSeconds>`}</Lap>`;
const tcx = (laps = lap('5000'), sport = 'Running') => `<TrainingCenterDatabase xmlns="http://www.garmin.com/xmlschemas/TrainingCenterDatabase/v2"><Activities><Activity Sport="${sport}">${laps}</Activity></Activities></TrainingCenterDatabase>`;
const point = (latitude, longitude, time = null) => `<trkpt lat="${latitude}" lon="${longitude}">${time === null ? '' : `<time>${time}</time>`}</trkpt>`;
const gpx = (points, additionalTracks = '') => `<gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1"><trk><trkseg>${points}</trkseg></trk>${additionalTracks}</gpx>`;

function fit({ sport = 'running', distance = 6400.9, duration = 2220.9, sessions = 1, type = 'activity' } = {}) {
  const encoder = new Encoder();
  encoder.onMesg(Profile.MesgNum.FILE_ID, {
    manufacturer: 'development', product: 1, type,
    timeCreated: new Date('2026-01-01T08:00:00Z'), serialNumber: 1234567,
  });
  for (let index = 0; index < sessions; index += 1) {
    encoder.onMesg(Profile.MesgNum.SESSION, {
      sport, totalDistance: distance, totalTimerTime: duration,
      totalElapsedTime: duration === undefined ? undefined : duration + 40,
    });
  }
  return encoder.close().buffer;
}

test('the synthetic Garmin TCX sample yields only the minimal local summary', async () => {
  const text = await readFile(new URL('../public/sample-run.tcx', import.meta.url), 'utf8');
  assert.deepEqual(xml(text), {
    distanceMeters: 6400, durationSeconds: 2220, format: 'TCX',
    source: 'Imported file — origin unverified',
  });
});

test('TCX sums lap summaries once and rounds down fractional distance and duration', () => {
  const parsed = xml(tcx(lap('2500.7', '60.4') + lap('2500.8', '60.8')));
  assert.equal(parsed.distanceMeters, 5001);
  assert.equal(parsed.durationSeconds, 121);
  assert.equal(xml(tcx(lap('5000', null))).durationSeconds, null);
});

test('TCX rejects other sports, multiple activities, missing summaries and invalid totals', () => {
  assert.throws(() => xml(tcx(lap('5000'), 'Biking')), /running activity/);
  assert.throws(() => xml('<TrainingCenterDatabase><Activities><Activity/><Activity/></Activities></TrainingCenterDatabase>'), /exactly one activity/);
  assert.throws(() => xml(tcx('')), /no lap distance/);
  assert.throws(() => xml(tcx('<Lap/>')), /Missing lap distance/);
  assert.throws(() => xml(tcx(lap('-1'))), /Invalid lap distance/);
  assert.throws(() => xml(tcx(lap('1', '-1'))), /Invalid lap duration/);
  assert.throws(() => xml(tcx(lap('1', 'NaN'))), /Invalid lap duration/);
  assert.throws(() => xml(tcx(lap('0.99'))), /between 1 and/);
  assert.throws(() => xml(tcx(lap('1000000.01'))), /between 1 and/);
  assert.equal(xml(tcx(lap('1000000'))).distanceMeters, 1_000_000);
  assert.throws(() => xml(tcx(lap('1e309'))), /Invalid lap distance/);
  assert.throws(() => xml(tcx('<Lap><DistanceMeters>5</DistanceMeters><DistanceMeters>10</DistanceMeters></Lap>')), /Ambiguous DistanceMeters/);
});

test('XML refuses malformed files, document types, entities, and unrelated documents', () => {
  assert.throws(() => xml('<TrainingCenterDatabase><Activities></TrainingCenterDatabase>'), /malformed/);
  assert.throws(() => xml(`<!DOCTYPE TrainingCenterDatabase SYSTEM "https://example.invalid/private">${tcx()}`), /document types and entities/);
  assert.throws(() => xml(`<!ENTITY gps "private">${tcx()}`), /document types and entities/);
  assert.throws(() => xml('<html/>'), /not a TCX/);
  assert.throws(() => xml(''), /empty/);
});

test('GPX derives distance locally and includes duration only with complete ordered timestamps', () => {
  const parsed = xml(gpx(point(0, 0, '2026-01-01T08:00:00Z') + point(0, 0.01, '2026-01-01T08:10:00Z')), 'GPX');
  assert.deepEqual(parsed, {
    distanceMeters: 1111, durationSeconds: 600, format: 'GPX',
    source: 'Imported file — origin unverified',
  });
  assert.equal(xml(gpx(point(0, 0) + point(0, 0.01)), 'GPX').durationSeconds, null);
  assert.equal(xml(gpx(point(0, 0, '2026-01-01T08:00:00Z') + point(0, 0.01)), 'GPX').durationSeconds, null);
});

test('GPX never bridges separate track segments and handles the antimeridian', () => {
  const separate = `<gpx><trk><trkseg>${point(0, 0)}${point(0, 0.01)}</trkseg><trkseg>${point(0, 100)}${point(0, 100.01)}</trkseg></trk></gpx>`;
  assert.equal(xml(separate, 'GPX').distanceMeters, 2223);
  assert.equal(xml(gpx(point(0, 179.999) + point(0, -179.999)), 'GPX').distanceMeters, 222);
});

test('GPX rejects invalid or missing coordinates, multiple tracks, absent routes, and invalid time', () => {
  for (const [latitude, longitude] of [[91, 0], [0, 181], ['NaN', 0], ['', 0], ['1oops', 0]]) {
    assert.throws(() => xml(gpx(point(latitude, longitude) + point(0, 0.01)), 'GPX'), /Invalid/);
  }
  assert.throws(() => xml(gpx('<trkpt lon="0"/>' + point(0, 0.01)), 'GPX'), /Invalid latitude/);
  assert.throws(() => xml(gpx(point(0, 0) + point(0, 0.01), '<trk/>'), 'GPX'), /exactly one track/);
  assert.throws(() => xml('<gpx><rte/></gpx>', 'GPX'), /exactly one track/);
  assert.throws(() => xml(gpx(point(0, 0)), 'GPX'), /two track points/);
  assert.throws(() => xml(gpx(point(0, 0, '2026-01-01T08:10:00Z') + point(0, 0.01, '2026-01-01T08:00:00Z')), 'GPX'), /out-of-order/);
  assert.throws(() => xml(gpx(point(0, 0, 'not-a-date') + point(0, 0.01)), 'GPX'), /timestamps/);
});

test('FIT importer reads official SDK-generated sessions and strips personal fields', () => {
  assert.deepEqual(parseRunFit(fit()), {
    distanceMeters: 6400, durationSeconds: 2220, format: 'FIT',
    source: 'Imported file — origin unverified',
  });
});

test('FIT rejects corruption, non-running activity, multiple sessions, and wrong file types', () => {
  const corrupt = fit();
  const bytes = new Uint8Array(corrupt);
  bytes[bytes.length - 1] ^= 0xff;
  assert.throws(() => parseRunFit(corrupt), /integrity check/);
  assert.throws(() => parseRunFit(new ArrayBuffer(20)), /integrity check/);
  assert.throws(() => parseRunFit(fit({ sport: 'cycling' })), /running activity/);
  assert.throws(() => parseRunFit(fit({ sessions: 2 })), /exactly one activity session/);
  assert.throws(() => parseRunFit(fit({ sessions: 0 })), /exactly one activity session/);
  assert.throws(() => parseRunFit(fit({ type: 'workout' })), /FIT activity file/);
  assert.throws(() => parseRunFit(fit({ distance: 0 })), /between 1 and/);
  assert.throws(() => parseRunFit(fit({ distance: 1_000_001 })), /between 1 and/);
});

test('FIT requires valid header CRC, a complete file, and exactly one file without trailing bytes', () => {
  const valid = fit();
  const headerCorrupt = valid.slice(0);
  new Uint8Array(headerCorrupt)[12] ^= 0xff;
  assert.throws(() => parseRunFit(headerCorrupt), /integrity check/);
  assert.throws(() => parseRunFit(valid.slice(0, -1)), /integrity check/);
  const trailingBytes = new Uint8Array(valid.byteLength + 1);
  trailingBytes.set(new Uint8Array(valid));
  assert.throws(() => parseRunFit(trailingBytes.buffer), /integrity check/);
  const concatenated = new Uint8Array(valid.byteLength * 2);
  concatenated.set(new Uint8Array(valid));
  concatenated.set(new Uint8Array(valid), valid.byteLength);
  assert.throws(() => parseRunFit(concatenated.buffer), /integrity check/);
});

test('file entry point rejects size and extension before reading and supports case-insensitive FIT', async () => {
  const unreadable = { name: 'private.fit', size: MAX_FILE_BYTES + 1, arrayBuffer() { throw new Error('must not read'); } };
  await assert.rejects(parseRunFile(unreadable), /smaller than 20 MB/);
  await assert.rejects(parseRunFile({ name: 'private.zip', size: 10 }), /FIT, TCX, or GPX/);
  await assert.rejects(parseRunFile({ name: 'empty.fit', size: 0 }), /empty/);
  const buffer = fit();
  assert.equal((await parseRunFile({ name: 'private.FiT', size: buffer.byteLength, async arrayBuffer() { return buffer; } })).distanceMeters, 6400);
});
