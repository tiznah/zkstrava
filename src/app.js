import { parseRunFile } from './import-run.js';
import { generateProof, verifyProof } from './proof.js';

const $ = (selector) => document.querySelector(selector);
let run = null;
let threshold = 5000;
let bundle = null;
let busy = false;
let importRevision = 0;
let verifying = false;
const km = (meters) => (meters / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });

function status(message, error = false) {
  $('#create-status').textContent = message;
  $('#create-status').classList.toggle('error', error);
}
function resetProof() {
  bundle = null;
  $('#download-proof').disabled = true;
  $('#commitment').textContent = 'Created with your proof';
  $('#proof-state').classList.remove('ready');
  $('#proof-state').replaceChildren(document.createElement('i'), document.createTextNode(!run ? ' Waiting for your run' : !threshold ? ' Choose a goal' : run.distanceMeters < threshold ? ' Goal not reached' : ' Ready to prove'));
}
function update() {
  $('#receipt-distance').replaceChildren(document.createTextNode(km(threshold || 0)), Object.assign(document.createElement('span'), { textContent: 'km' }));
  $('#generate-proof').disabled = busy || !run || !threshold || run.distanceMeters < threshold;
  $('#run-file').disabled = busy;
  $('#remove-run').disabled = busy;
  $('#sample-run').disabled = busy;
  $('#custom-distance').disabled = busy;
  document.querySelectorAll('.goal-button').forEach((button) => { button.disabled = busy; });
  $('#dropzone').setAttribute('aria-disabled', String(busy));
  $('#generate-proof').classList.toggle('spinner', busy);
  $('#generate-proof').replaceChildren(document.createTextNode(busy ? 'Creating & checking your proof…' : 'Generate private proof'), Object.assign(document.createElement('span'), { textContent: busy ? '◌' : '↗' }));
  if (!busy) {
    if (!threshold) status('Choose a distance between 0.001 and 1,000 km, in whole meters.', true);
    else if (!run) status('Import a run to get started.');
    else if (run.distanceMeters < threshold) status('This run does not reach this goal. Choose a shorter distance.', true);
    else if (bundle) status('Proof verified locally. Ready to download and share.');
    else status('Your run meets this goal. Ready to create a private proof.');
  }
}
async function importFile(file, expectedRevision) {
  if (busy || !file || (expectedRevision !== undefined && expectedRevision !== importRevision)) return;
  const revision = ++importRevision;
  run = null;
  resetProof();
  $('#run-summary').hidden = true;
  $('#dropzone').hidden = false;
  update();
  status('Reading your file locally…');
  try {
    const parsed = await parseRunFile(file);
    if (revision !== importRevision) return;
    run = parsed;
    $('#file-name').textContent = file.name;
    const duration = parsed.durationSeconds === null ? '' : ` · ${Math.floor(parsed.durationSeconds / 60)} min`;
    $('#file-details').textContent = `${km(parsed.distanceMeters)} km${duration} · ${parsed.format} · Only visible here. Origin unverified.`;
    $('#run-summary').hidden = false;
    $('#dropzone').hidden = true;
    resetProof();
    update();
  } catch (error) {
    if (revision !== importRevision) return;
    update();
    status(error.message || 'This run could not be read. Choose a Garmin FIT, TCX, or GPX file.', true);
  } finally {
    $('#run-file').value = '';
  }
}

$('#run-file').addEventListener('change', (event) => importFile(event.target.files[0]));
$('#dropzone').setAttribute('role', 'button');
$('#dropzone').setAttribute('aria-label', 'Choose a running activity file');
$('#dropzone').addEventListener('keydown', (event) => {
  if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (!busy) $('#run-file').click(); }
});
for (const eventName of ['dragover', 'dragenter']) $('#dropzone').addEventListener(eventName, (event) => {
  event.preventDefault(); if (!busy) $('#dropzone').classList.add('drag-over');
});
for (const eventName of ['dragleave', 'drop']) $('#dropzone').addEventListener(eventName, () => $('#dropzone').classList.remove('drag-over'));
$('#dropzone').addEventListener('drop', (event) => {
  event.preventDefault();
  if (event.dataTransfer.files.length !== 1) { status('Choose one activity file at a time.', true); return; }
  importFile(event.dataTransfer.files[0]);
});
$('#sample-run').addEventListener('click', async () => {
  if (busy) return;
  const requestRevision = ++importRevision;
  try {
    const response = await fetch('/sample-run.tcx');
    if (!response.ok) throw new Error('The sample could not be loaded.');
    const sample = await response.blob();
    if (requestRevision !== importRevision || busy) return;
    await importFile(new File([sample], 'Sample run (synthetic).tcx', { type: 'application/xml' }), requestRevision);
  } catch (error) { if (requestRevision === importRevision) status(error.message, true); }
});
$('#remove-run').addEventListener('click', () => {
  if (busy) return;
  ++importRevision;
  run = null;
  $('#run-summary').hidden = true;
  $('#file-name').textContent = '';
  $('#file-details').textContent = '';
  $('#dropzone').hidden = false;
  $('#run-file').value = '';
  resetProof();
  update();
});
document.querySelectorAll('.goal-button').forEach((button) => button.addEventListener('click', () => {
  if (busy) return;
  threshold = Number(button.dataset.meters);
  $('#custom-distance').value = '';
  document.querySelectorAll('.goal-button').forEach((item) => {
    const selected = item === button;
    item.classList.toggle('selected', selected);
    item.setAttribute('aria-pressed', String(selected));
  });
  resetProof();
  update();
}));
$('#custom-distance').addEventListener('input', (event) => {
  const value = event.target.value;
  const meters = Number(value) * 1000;
  threshold = value && Number.isFinite(meters) && meters >= 1 && meters <= 1_000_000 && Math.abs(meters - Math.round(meters)) < 1e-7 ? Math.round(meters) : null;
  document.querySelectorAll('.goal-button').forEach((button) => { button.classList.remove('selected'); button.setAttribute('aria-pressed', 'false'); });
  resetProof();
  update();
});
$('#generate-proof').addEventListener('click', async () => {
  if (busy || !run || !threshold || run.distanceMeters < threshold) return;
  busy = true;
  resetProof();
  update();
  status('Building a zero-knowledge proof on your device. This may take a few seconds.');
  try {
    bundle = await generateProof(run.distanceMeters, threshold);
    $('#proof-state').classList.add('ready');
    $('#proof-state').replaceChildren(document.createElement('i'), document.createTextNode(' Verified · development proof'));
    $('#commitment').textContent = `${bundle.commitment.slice(0, 20)}…${bundle.commitment.slice(-8)}`;
    $('#download-proof').disabled = false;
    busy = false;
    update();
  } catch (error) {
    busy = false;
    resetProof();
    update();
    status(error.message || 'The proof could not be generated. Refresh and try again.', true);
  }
});
$('#download-proof').addEventListener('click', () => {
  if (!bundle) return;
  const objectUrl = URL.createObjectURL(new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' }));
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = `zkstrava-${bundle.thresholdMeters}m-proof.json`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
});
function showView(view, scroll) {
  const verify = view === 'verify';
  $('#create-view').hidden = verify;
  $('#verify-view').hidden = !verify;
  $('#studio-title').textContent = verify ? 'Trust the proof. Keep the mystery.' : 'Every run has a story. Keep yours.';
  document.querySelectorAll('[data-view]').forEach((button) => {
    const selected = button.dataset.view === view;
    button.classList.toggle('active', selected);
    button.setAttribute('aria-pressed', String(selected));
  });
  if (scroll) $('#studio').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
document.querySelectorAll('[data-view]').forEach((button) => button.addEventListener('click', () => showView(button.dataset.view, true)));
function verificationResult(symbol, title, detail, state = '') {
  const result = $('#verification-result');
  result.className = `verification-result ${state}`;
  result.replaceChildren(Object.assign(document.createElement('span'), { className: 'verify-empty', textContent: symbol }), Object.assign(document.createElement('strong'), { textContent: title }), Object.assign(document.createElement('p'), { textContent: detail }));
}
$('#proof-file').addEventListener('change', async (event) => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || verifying) return;
  verifying = true;
  $('#proof-file').disabled = true;
  verificationResult('◌', 'Checking the proof…', 'Verifying locally with the zkStrava development verification key.');
  try {
    if (file.size > 100 * 1024) throw new Error('Choose a proof JSON file under 100 KB.');
    const candidate = JSON.parse(await file.text());
    if (await verifyProof(candidate)) verificationResult('✓', `Goal verified: at least ${km(candidate.thresholdMeters)} km`, 'Valid v0 development proof. The private value meets this goal. Garmin origin and a real run are not verified.', 'valid');
    else verificationResult('×', 'Proof could not be verified', 'This file is invalid, has been changed, or belongs to a different circuit or development key.', 'invalid');
  } catch (error) {
    verificationResult('×', 'Unable to verify this file', error instanceof SyntaxError ? 'This is not a valid JSON proof file.' : error.message, 'invalid');
  } finally {
    verifying = false;
    $('#proof-file').disabled = false;
  }
});
update();
