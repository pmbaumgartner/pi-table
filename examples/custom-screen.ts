import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Container, Text } from "@earendil-works/pi-tui";
import { createTaskTable } from "./task-table.js";

/** Build first, then load with pi --extension ./examples/custom-screen.ts. */
export default function customScreenExample(pi: ExtensionAPI): void {
  pi.registerCommand("table-screen", {
    description: "Open the fixed-width table screen",
    handler: async (_args, ctx) => {
      if (ctx.mode !== "tui") return;

      await ctx.ui.custom<void>((_tui, _theme, keybindings, done) => {
        const panel = new Container();
        panel.addChild(createTaskTable(() => ctx.ui.theme));
        const closeKeys = keybindings.getKeys("tui.select.cancel").join(" / ");
        panel.addChild(new Text(`${closeKeys}: close table screen`, 0, 0));

        // Only this host wrapper owns input and completion; Table is display-only.
        return {
          render: width => panel.render(width),
          invalidate: () => panel.invalidate(),
          handleInput: data => {
            if (keybindings.matches(data, "tui.select.cancel")) done();
          },
        };
      });
      ctx.ui.notify("Table screen closed", "info");
    },
  });
}
