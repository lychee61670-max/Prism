import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import {
  taskSessionKey,
  taskSessionLabel,
  type TaskSessionGroup,
} from "@t3tools/client-runtime/state/thread-relationships";
import { threadDisplayTitle } from "@t3tools/client-runtime/operations";
import { isThreadWorking } from "@t3tools/client-runtime/state/thread-inbox";
import { useGT, useMessages } from "gt-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppText } from "../../components/ui/AppText";
import { SymbolView } from "../../components/ui/AppSymbol";

export function TaskSessionList(props: {
  readonly group: TaskSessionGroup<EnvironmentThreadShell>;
  readonly onSelect: (thread: EnvironmentThreadShell) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [expanded, setExpanded] = useState(false);
  return (
    <View className="mx-4 mb-1">
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded(!expanded)}
        className="min-h-11 flex-row items-center gap-2 px-2"
      >
        <SymbolView name={expanded ? "chevron.down" : "chevron.right"} size={12} />
        <AppText className="flex-1 text-xs text-muted-foreground">
          {gt("Task · {count} sessions", { count: props.group.sessions.length })}
        </AppText>
        {props.group.sessions.some(({ thread }) => isThreadWorking(thread)) ? (
          <AppText className="text-xs text-muted-foreground">{gt("Working")}</AppText>
        ) : null}
      </Pressable>
      {expanded ? (
        <View className="ml-3 border-l border-border pl-2">
          {props.group.sessions.map((session) => (
            <Pressable
              key={taskSessionKey(session.thread)}
              accessibilityRole="button"
              onPress={() => props.onSelect(session.thread)}
              className="min-h-11 justify-center gap-1 px-2 py-2"
            >
              <AppText className="text-sm text-foreground">{taskSessionLabel(session, m)}</AppText>
              {session.kind === "delegation" ? (
                <AppText numberOfLines={1} className="text-xs text-muted-foreground">
                  {threadDisplayTitle(session.thread, m)}
                </AppText>
              ) : null}
              <AppText numberOfLines={1} className="text-xs text-muted-foreground">
                {session.thread.modelSelection.model}
              </AppText>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}
