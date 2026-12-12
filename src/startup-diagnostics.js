export const startupStages = [
  'AUDIO',
  'BACKEND',
  'MICROPHONE',
  'CONFIGURATION',
  'WHIP_SIGNALING',
  'WHIP_ICE',
  'TRANSCRIPTS',
  'AGENT',
];

const labels = {
  AUDIO: 'Audio playback could not start.',
  BACKEND: 'The voice backend could not reserve a session.',
  MICROPHONE: 'The microphone could not be opened.',
  CONFIGURATION: 'The Agora connection configuration is invalid.',
  WHIP_SIGNALING: 'The Agora WHIP signaling request did not complete.',
  WHIP_ICE: 'The Agora media transport did not connect.',
  TRANSCRIPTS: 'The live conversation text could not connect.',
  AGENT: 'The cloud voice agent could not start.',
};

function isMs(value) {
  return Number.isInteger(value) && value >= 0 && value <= 300_000;
}

export function startupLabel(stage) {
  return labels[stage];
}

export function validStartupReport(report) {
  return (
    report &&
    ['ready', 'failed'].includes(report.status) &&
    isMs(report.elapsedMs) &&
    (report.errorCode === undefined ||
      (typeof report.errorCode === 'string' && /^[A-Z][A-Z_0-9]{0,39}$/.test(report.errorCode))) &&
    Array.isArray(report.stages) &&
    report.stages.length <= startupStages.length &&
    report.stages.every(
      (step) =>
        step &&
        startupStages.includes(step.stage) &&
        ['pending', 'ready', 'failed'].includes(step.status) &&
        isMs(step.elapsedMs) &&
        (step.httpStatus === undefined ||
          (Number.isInteger(step.httpStatus) && step.httpStatus >= 400 && step.httpStatus <= 599)),
    )
  );
}
