/** Where a group's whiteboard is kept on this device (left out of cloud backups: it can hold pictures). */
export const boardKey = (groupId: string) => `gboard.${groupId}`;
