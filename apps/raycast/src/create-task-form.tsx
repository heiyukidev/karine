import {
  Action,
  ActionPanel,
  Form,
  showHUD,
  showToast,
  Toast,
} from "@raycast/api";
import { createInboxTask } from "./inbox";

const Command = () => {
  const handleSubmit = async (values: { title: string }) => {
    const title = values.title.trim();
    if (!title) {
      await showToast({
        style: Toast.Style.Failure,
        title: "Title is required",
      });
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

  return (
    <Form
      actions={
        <ActionPanel>
          <Action.SubmitForm title="Create Task" onSubmit={handleSubmit} />
        </ActionPanel>
      }
    >
      <Form.TextField
        id="title"
        title="Title"
        placeholder="What do you need to do?"
      />
    </Form>
  );
};

export default Command;
