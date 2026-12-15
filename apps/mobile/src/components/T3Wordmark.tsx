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
      viewBox="36.7976 34.3098 65.5396 65.5396"
    >
      <ThemedPath
        d="M36.7976 96.625V37.5341H61.2073C65.6314 37.5341 69.4496 38.3324 72.6619 39.9289C75.8935 41.5061 78.3844 43.776 80.1349 46.7383C81.8852 49.6812 82.7605 53.1724 82.7605 57.2119C82.7605 61.309 81.866 64.7905 80.0771 67.6566C78.2883 70.5034 75.7491 72.677 72.46 74.1774C69.1707 75.6585 65.2755 76.399 60.7745 76.399H45.3381V65.1464H58.12C60.2744 65.1464 62.0729 64.8675 63.5155 64.3096C64.9774 63.7326 66.0834 62.867 66.8336 61.7129C67.5837 60.5395 67.9589 59.0391 67.9589 57.2119C67.9589 55.3845 67.5837 53.8745 66.8336 52.6819C66.0834 51.4701 64.9774 50.566 63.5155 49.9697C62.0536 49.3543 60.2551 49.0464 58.12 49.0464H51.0799V96.625H36.7976ZM70.0651 69.6186L84.7801 96.625H69.1995L54.773 69.6186H70.0651Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
      <ThemedPath
        d="M102.3372 37.5341V44.1126C102.3372 45.9399 101.9718 47.7865 101.2408 49.6524C100.5291 51.4989 99.5961 53.2301 98.442 54.8459C97.2879 56.4616 96.0665 57.8274 94.7777 58.943L88.7763 55.6538C89.6611 54.1919 90.4497 52.5472 91.1423 50.7199C91.8347 48.8732 92.181 46.6805 92.181 44.1414V37.5341H102.3372Z"
        color={props.color}
        colorClassName={props.colorClassName}
        fill="currentColor"
      />
    </Svg>
  );
}
