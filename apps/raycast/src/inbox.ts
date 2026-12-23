import { getKarineTransport } from "./mcp";
import { createInboxTaskWithTransport } from "./inboxCapture";

export const createInboxTask = async (title: string): Promise<void> => {
  await createInboxTaskWithTransport(getKarineTransport(), title);
};
