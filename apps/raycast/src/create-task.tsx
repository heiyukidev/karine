import { LaunchProps, showHUD, showToast, Toast } from "@raycast/api";
import { createInboxTask } from "./inbox";

const Command = async (
  props: LaunchProps<{ arguments: { title: string } }>,
) => {
  const title = props.arguments.title?.trim() ?? "";
  if (!title) {
    await showToast({ style: Toast.Style.Failure, title: "Title is required" });
    return;
  }

  try {
    await createInboxTask(title);
    await showHUD("Created");
  } catch (error) {
    await showToast({
      style: Toast.Style.Failure,
      title: "Could not create task",
      message: error instanceof Error ? error.message : "Unknown error",
    });
  }
};

export default Command;
