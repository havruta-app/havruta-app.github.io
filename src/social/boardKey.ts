/** Where a group's whiteboard is kept on this device (left out of cloud backups: it can hold pictures). */
export const boardKey = (groupId: string) => `gboard.${groupId}`;
/** Where a group room's shared notes and chat are kept on this device (also left out of cloud backups). */
export const talkKey = (groupId: string) => `gtalk.${groupId}`;
