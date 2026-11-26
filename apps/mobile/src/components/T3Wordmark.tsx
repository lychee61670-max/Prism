import type { ColorValue } from "react-native";
import Svg, { Path } from "react-native-svg";
import { withUniwind } from "uniwind";

const ThemedPath = withUniwind(Path);

export function T3Wordmark(props: {
  readonly height: number;
  readonly color?: ColorValue;
  readonly colorClassName?: string;
}) {
  return (
    <Svg
      accessibilityLabel="Prism"
      height={props.height}
      width={props.height}
      viewBox="27.875 27.875 72.25 72.25"
    >
      <ThemedPath
        d="M28.625 36.875h12.125v12.25H28.625ZM41.625 49.875h11.875v11.625H41.625ZM28.625 61.125h13.625v14.75H28.625ZM54 62.875h11.875v11.625H54ZM39.875 73.625h14.875v14.875H39.875ZM66.75 75h12.125v12.125H66.75ZM27.875 84.5h16v15.625h-16ZM52 86.375h15v13.75H52ZM77.375 86.375h14.25v13.75H77.375Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M42.875 27.875h9.25V35h-9.25ZM56 38.25h8.625v9.5H56ZM67.875 51h9.5v9.25h-9.5ZM80.25 63.875h8.625V73H80.25Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.78}
      />
      <ThemedPath
        d="M69.625 28.125h6.5V33.5h-6.5ZM81.875 40.25h6.75v6.5h-6.75ZM94.75 53h5.375v6.25H94.75Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.58}
      />
      <ThemedPath
        d="M95.875 28.375H100V33h-4.125Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
        fillOpacity={0.42}
      />
    </Svg>
  );
}
