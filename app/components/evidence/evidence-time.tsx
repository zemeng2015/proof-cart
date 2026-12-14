export function EvidenceTime({value}: {value: number}) {
  const date = new Date(value);
  if (!Number.isSafeInteger(value) || value < 0 || !Number.isFinite(date.getTime())) return <span>Unknown time</span>;
  const iso = date.toISOString();
  return <time dateTime={iso}>{iso}</time>;
}
