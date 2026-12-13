// A saved guest transcript remains a recording, even if its original transport was live.
export function describeSession(session, { capturedNow = false } = {}) {
  if (!session || session.locked || !session.after || !session.diff) {
    return { label: 'No verified session', timestamp: null };
  }
  const version = session.diff.targetUname?.match(/^QNX\s+\S+\s+([\d.]+)/)?.[1];
  const timestamp = session.after.capturedAt;
  return {
    label: capturedNow ? 'Captured this session' : `Recorded QNX${version ? ' ' + version : ''} session`,
    timestamp: typeof timestamp === 'string' && Number.isFinite(Date.parse(timestamp)) ? timestamp : null
  };
}
