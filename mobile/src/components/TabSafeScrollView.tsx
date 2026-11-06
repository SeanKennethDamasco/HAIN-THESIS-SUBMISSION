/**
 * Horizontal ScrollView for lists inside the swipeable main tabs (tag chips,
 * photo carousels, filter chips).
 *
 * The tab pages are a native pager. On Android it takes every sideways swipe,
 * so a plain RN horizontal ScrollView never gets to scroll and the swipe jumps
 * to the next tab instead. gesture-handler's ScrollView claims the swipe at the
 * root before the pager sees it. A list that doesn't overflow can't scroll, so
 * swiping on it still changes tabs.
 */
export { ScrollView as TabSafeScrollView } from "react-native-gesture-handler";
