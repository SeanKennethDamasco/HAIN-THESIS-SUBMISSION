import React, { useState, useCallback, useRef, useEffect, useMemo } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  SectionList,
  ActivityIndicator,
  Keyboard,
  StyleSheet,
} from "react-native";
import Image from "../../components/CachedImage";
import Text from "../../components/Text";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  RecentSearch,
  loadRecentSearches as readRecentSearches,
  recentSearchKey,
  saveRecentSearches,
  withRecentSearch,
} from "../../utils/recentSearches";
import { useFocusEffect, useNavigation } from "@react-navigation/native";
import { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { FeedStackParamList } from "../../navigation/types";
import { useAuthStore } from "../../store/authStore";
import {
  feedApi,
  SearchResults,
  SearchUser,
  SearchPost,
  OfficialRecipe,
} from "../../api/feedApi";
import UserBadge from "../../components/UserBadge";
import { useTheme } from "../../hooks/useTheme";
import { navigateToProfile } from "../../utils/navigateToProfile";
import { hainAlert } from "../../components/hainAlert";
import { SkeletonList } from "../../components/Skeleton";

// ─── Constants ────────────────────────────────────────────────────────────────
const BRAND      = "#1B4332";
const BRAND_LIGHT = "#e8f5f0";
const ACCENT     = "#D97706";

type Nav = NativeStackNavigationProp<FeedStackParamList>;

// ─── Section / Item types ─────────────────────────────────────────────────────
type SectionItem =
  | { kind: "recent";   entry: RecentSearch }
  | { kind: "user";     data: SearchUser; suggested?: boolean }
  | { kind: "recipe";   data: SearchPost }
  | { kind: "official"; data: OfficialRecipe }
  | { kind: "empty" };

interface SearchSection {
  title: string;
  key: string;
  data: SectionItem[];
  totalCount: number;
}

// ─── Keyword highlight ────────────────────────────────────────────────────────
function HighlightText({
  text,
  highlight,
  style,
  numberOfLines,
}: {
  text: string;
  highlight: string;
  style?: object | object[];
  numberOfLines?: number;
}) {
  const safeText = text ?? "";
  if (!highlight.trim()) {
    return <Text style={style} numberOfLines={numberOfLines}>{safeText}</Text>;
  }
  const idx = safeText.toLowerCase().indexOf(highlight.trim().toLowerCase());
  if (idx === -1) {
    return <Text style={style} numberOfLines={numberOfLines}>{text}</Text>;
  }
  return (
    <Text style={style} numberOfLines={numberOfLines}>
      {safeText.slice(0, idx)}
      <Text style={{ color: ACCENT, fontWeight: "700" }}>
        {safeText.slice(idx, idx + highlight.trim().length)}
      </Text>
      {safeText.slice(idx + highlight.trim().length)}
    </Text>
  );
}

// ─── SearchScreen ─────────────────────────────────────────────────────────────
const SearchScreen = () => {
  const navigation     = useNavigation<Nav>();
  const theme          = useTheme();
  const { user: me }   = useAuthStore();

  const [query, setQuery]             = useState("");
  const [results, setResults]         = useState<SearchResults | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [recentSearches, setRecentSearches] = useState<RecentSearch[]>([]);
  // Key of the recent entry being checked/opened (shows a spinner on it).
  const [openingRecent, setOpeningRecent] = useState<string | null>(null);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [discoveredUsers, setDiscoveredUsers]   = useState<SearchUser[]>([]);
  const [discoveredPosts, setDiscoveredPosts]   = useState<SearchPost[]>([]);
  const [discoveredHain, setDiscoveredHain]     = useState<OfficialRecipe[]>([]);

  // Track optimistic follow state per user id
  const [followMap, setFollowMap] = useState<Record<string, { isFollowing: boolean; status: string }>>({});
  const followInFlight = useRef(new Set<string>());

  // People-intent keywords (EN + FIL)
  const PEOPLE_KEYWORDS = useMemo(() => new Set([
    "people", "person", "persons", "user", "users", "friend", "friends",
    "someone", "anyone", "who", "follow", "followers", "following",
    "tao", "mga tao", "sino", "kanino", "lahat", "mga", "account",
  ]), []);

  // Food-intent keywords (EN + FIL)
  const FOOD_KEYWORDS = useMemo(() => new Set([
    "food", "foods", "eat", "eating", "recipe", "recipes", "dish", "dishes",
    "meal", "meals", "cook", "cooking", "yummy", "delicious", "tasty",
    "hungry", "hunger", "busog", "gutom", "kain", "kumain", "pagkain",
    "lutuin", "luto", "masarap", "ulam", "meryenda", "snack", "lunch",
    "dinner", "breakfast", "almusal", "tanghalian", "hapunan",
  ]), []);

  const POSTS_PREVIEW    = 6;
  const OFFICIAL_PREVIEW = 7;

  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inputRef      = useRef<TextInput>(null);

  // ── 5. Load recent searches (declared with useCallback before any early return) ──
  const loadRecentSearches = useCallback(async () => {
    setRecentSearches(await readRecentSearches());
  }, []);

  useEffect(() => {
    const t = setTimeout(() => inputRef.current?.focus(), 100);
    return () => clearTimeout(t);
  }, []);

  // Reload on focus: "View All" can add entries while this screen is open.
  useFocusEffect(
    useCallback(() => {
      loadRecentSearches();
    }, [loadRecentSearches]),
  );

  // ── Recent search persistence ─────────────────────────────────────────────
  const rememberRecent = useCallback((entry: RecentSearch) => {
    setRecentSearches((prev) => {
      const next = withRecentSearch(prev, entry);
      saveRecentSearches(next);
      return next;
    });
  }, []);

  const saveRecentSearch = useCallback((q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    rememberRecent({ type: "query", text: trimmed });
  }, [rememberRecent]);

  const removeRecentSearch = useCallback((entry: RecentSearch) => {
    const key = recentSearchKey(entry);
    setRecentSearches((prev) => {
      const next = prev.filter((e) => recentSearchKey(e) !== key);
      saveRecentSearches(next);
      return next;
    });
  }, []);

  const clearAllRecentSearches = useCallback(() => {
    setRecentSearches([]);
    saveRecentSearches([]);
  }, []);

  // Opening a profile/post/recipe from search adds it to Recent Searches.
  const openUser = useCallback((u: SearchUser) => {
    rememberRecent({ type: "user", id: u.id, name: u.name, avatar: u.avatar ?? null });
    navigateToProfile(navigation, u.id, useAuthStore.getState().user?.user_id);
  }, [navigation, rememberRecent]);

  const openPost = useCallback((p: SearchPost) => {
    rememberRecent({
      type: "post",
      id: p.id,
      title: (p.isRecipePost ? p.title : p.description || p.title) || `Post by ${p.user.name}`,
      image: p.isRecipePost ? p.image ?? null : p.user.avatar ?? null,
      isRecipePost: p.isRecipePost,
    });
    navigation.navigate("RecipeDetail", { postId: p.id });
  }, [navigation, rememberRecent]);

  const openOfficial = useCallback((r: OfficialRecipe) => {
    rememberRecent({ type: "official", id: r.id, title: r.title, image: r.image ?? null });
    navigation.navigate("OfficialRecipeDetail", { recipeId: r.id, title: r.title });
  }, [navigation, rememberRecent]);

  // ── Run full search → API ─────────────────────────────────────────────────
  const runSearch = useCallback(async (q: string) => {
    const trimmed = q.trim();
    if (trimmed.length < 1) {
      setResults(null);
      setDiscoveredUsers([]);
      setHasSearched(false);
      setSearchError(null);
      return;
    }
    setIsSearching(true);
    setHasSearched(true);
    setSearchError(null);

    const lower         = trimmed.toLowerCase();
    const isPeopleQuery = PEOPLE_KEYWORDS.has(lower);
    const isFoodQuery   = FOOD_KEYWORDS.has(lower);

    try {
      const [data, discUsers, discPosts, discHain] = await Promise.all([
        feedApi.search(trimmed),
        isPeopleQuery ? feedApi.discoverUsers(20).catch(() => [])      : Promise.resolve([]),
        isFoodQuery   ? feedApi.discoverPosts(10).catch(() => [])      : Promise.resolve([]),
        isFoodQuery   ? feedApi.discoverHainRecipes(8).catch(() => []) : Promise.resolve([]),
      ]);

      setResults(data);

      // People: real matches first, fill with discovered (no duplicates)
      if (isPeopleQuery) {
        const existingIds = new Set(data.users.map((u) => u.id));
        setDiscoveredUsers(discUsers.filter((u) => !existingIds.has(u.id)) as SearchUser[]);
      } else {
        setDiscoveredUsers([]);
      }

      // Posts: real matches first, fill with discovered (no duplicates).
      // Freemium's capped results aren't topped up past the cap.
      if (isFoodQuery && !data.resultsLimited && !data.ingredientOnly) {
        const existingPostIds = new Set(data.posts.map((p) => p.id));
        setDiscoveredPosts((discPosts as SearchPost[]).filter((p) => !existingPostIds.has(p.id)));
        const existingHainIds = new Set(data.officialRecipes.map((r) => r.id));
        setDiscoveredHain((discHain as OfficialRecipe[]).filter((r) => !existingHainIds.has(r.id)));
      } else {
        setDiscoveredPosts([]);
        setDiscoveredHain([]);
      }

      // Seed follow map
      setFollowMap((prev) => {
        const next = { ...prev };
        for (const u of [...data.users, ...discUsers]) {
          if (!(u.id in next)) {
            next[u.id] = { isFollowing: u.isFollowing, status: u.followStatus };
          }
        }
        return next;
      });
      saveRecentSearch(trimmed);
    } catch (err: any) {
      setResults(null);
      setDiscoveredUsers([]);
      setDiscoveredPosts([]);
      setDiscoveredHain([]);
      const msg =
        err?.response?.data?.error ||
        err?.message ||
        "Unknown error";
      setSearchError(msg);
      console.log("[Search] API error:", msg, "| status:", err?.response?.status, "| URL:", err?.config?.url);
    } finally {
      setIsSearching(false);
    }
  }, [saveRecentSearch, PEOPLE_KEYWORDS, FOOD_KEYWORDS]);

  // ── 1. 500ms debounce while typing ───────────────────────────────────────
  const handleChangeText = useCallback((text: string) => {
    setQuery(text);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    if (text.trim().length < 1) {
      setResults(null);
      setHasSearched(false);
      return;
    }
    debounceTimer.current = setTimeout(() => runSearch(text), 500);
  }, [runSearch]);

  const handleSubmitSearch = useCallback(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    Keyboard.dismiss();
    runSearch(query);
  }, [query, runSearch]);

  const handleRecentPress = useCallback((term: string) => {
    setQuery(term);
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    runSearch(term);
  }, [runSearch]);

  // Reopens a profile/post/recipe from Recent Searches. Checks it still
  // exists first, so a deleted one shows "No longer available" instead of
  // a blank screen.
  const openRecentEntry = useCallback(async (entry: RecentSearch) => {
    if (entry.type === "query") {
      handleRecentPress(entry.text);
      return;
    }
    const key = recentSearchKey(entry);
    if (openingRecent) return;
    setOpeningRecent(key);
    try {
      if (entry.type === "user") await feedApi.getUserProfile(entry.id);
      else if (entry.type === "post") await feedApi.getPostById(entry.id);
      else await feedApi.getOfficialRecipe(entry.id);
    } catch (err: any) {
      setOpeningRecent(null);
      const status = err?.response?.status;
      if (status === 404 || status === 410 || status === 403) {
        hainAlert(
          "No Longer Available",
          entry.type === "user"
            ? "This account no longer exists or isn't available to you."
            : "This post or recipe has been removed or is no longer available.",
          [
            { text: "Keep", style: "cancel" },
            { text: "Remove from Recent", style: "destructive", onPress: () => removeRecentSearch(entry) },
          ],
        );
      } else {
        hainAlert("Connection Problem", "Couldn't open this right now. Please try again.");
      }
      return;
    }
    setOpeningRecent(null);
    rememberRecent(entry);
    if (entry.type === "user") {
      navigateToProfile(navigation, entry.id, useAuthStore.getState().user?.user_id);
    } else if (entry.type === "post") {
      navigation.navigate("RecipeDetail", { postId: entry.id });
    } else {
      navigation.navigate("OfficialRecipeDetail", { recipeId: entry.id, title: entry.title });
    }
  }, [handleRecentPress, navigation, openingRecent, rememberRecent, removeRecentSearch]);

  const handleClearInput = useCallback(() => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current);
    setQuery("");
    setResults(null);
    setHasSearched(false);
    inputRef.current?.focus();
  }, []);

  // ── Follow / Unfollow (calls real API, optimistic UI) ────────────────────
  const handleFollow = useCallback(async (userId: string, currentStatus: "none" | "pending" | "accepted") => {
    if (followInFlight.current.has(userId)) return;
    followInFlight.current.add(userId);

    const shouldUnfollow = currentStatus === "accepted" || currentStatus === "pending";

    // Optimistic update
    setFollowMap((prev) => ({
      ...prev,
      [userId]: {
        isFollowing: false,
        status: shouldUnfollow ? "none" : "pending",
      },
    }));

    try {
      if (shouldUnfollow) {
        await feedApi.unfollowUser(userId);
        setFollowMap((prev) => ({
          ...prev,
          [userId]: { isFollowing: false, status: "none" },
        }));
      } else {
        const res = await feedApi.followUser(userId);
        // status can be "accepted" (public account) or "pending" (private)
        setFollowMap((prev) => ({
          ...prev,
          [userId]: {
            isFollowing: res.status === "accepted",
            status: res.status,
          },
        }));
      }
    } catch {
      // Rollback optimistic update
      setFollowMap((prev) => ({
        ...prev,
        [userId]: {
          isFollowing: currentStatus === "accepted",
          status: currentStatus,
        },
      }));
      hainAlert("Error", "Could not update follow status. Please try again.");
    } finally {
      followInFlight.current.delete(userId);
    }
  }, []);

  // ── 3+4+6. Build SectionList sections ────────────────────────────────────
  const sections = useMemo((): SearchSection[] => {
    // Show recent when bar is empty / not searched
    if (!hasSearched || !results) {
      if (recentSearches.length === 0) return [{ title: "", key: "welcome", data: [{ kind: "empty" }], totalCount: 0 }];
      return [{
        title: "Recent Searches",
        key: "recent",
        data: recentSearches.map((entry) => ({ kind: "recent" as const, entry })),
        totalCount: recentSearches.length,
      }];
    }

    const hasUsers    = results.users.length > 0;
    const hasPosts    = results.posts.length > 0;
    const hasOfficial = results.officialRecipes.length > 0;
    const hasAny      = hasUsers || hasPosts || hasOfficial
                      || discoveredUsers.length > 0
                      || discoveredPosts.length > 0
                      || discoveredHain.length > 0;

    if (!hasAny) {
      return [{ title: "", key: "empty", data: [{ kind: "empty" }], totalCount: 0 }];
    }

    const q = query.trim().toLowerCase();

    // 3. Prefix-first then alphabetical
    const prefixFirst = (a: string | null | undefined, b: string | null | undefined) => {
      const as = (a ?? "").toLowerCase();
      const bs = (b ?? "").toLowerCase();
      const aP = as.startsWith(q);
      const bP = bs.startsWith(q);
      if (aP && !bP) return -1;
      if (!aP && bP) return 1;
      return as.localeCompare(bs);
    };

    // 6. People section — real matches first, then discovered suggestions
    const matchedPeople = hasUsers
      ? [...results.users].sort((a, b) => prefixFirst(a.name, b.name)).map((u) => ({ kind: "user" as const, data: u, suggested: false }))
      : [];
    const suggestedPeople = discoveredUsers.map((u) => ({ kind: "user" as const, data: u, suggested: true }));
    const allPeople = [...matchedPeople, ...suggestedPeople];
    const peopleSection: SearchSection | null = allPeople.length > 0 ? {
      title: "People",
      key: "people",
      totalCount: allPeople.length,
      data: allPeople,
    } : null;

    // 4. Posts — real matches first, then discovered fill (no duplicates)
    const sortedRealPosts = hasPosts
      ? [...results.posts].sort((a, b) => {
          if (b.score !== a.score) return b.score - a.score;
          if (b.likesCount !== a.likesCount) return b.likesCount - a.likesCount;
          return prefixFirst(a.title, b.title);
        })
      : [];
    const mergedPosts = [
      ...sortedRealPosts,
      ...discoveredPosts,
    ].map((p) => ({ kind: "recipe" as const, data: p }));
    const userPostsSection: SearchSection | null = mergedPosts.length > 0 ? {
      title: "Posts",
      key: "recipes",
      totalCount: mergedPosts.length,
      data: mergedPosts.slice(0, POSTS_PREVIEW),
    } : null;

    // HAIN Library — real matches first, then discovered fill
    const sortedRealHain = hasOfficial
      ? [...results.officialRecipes].sort((a, b) => prefixFirst(a.title, b.title))
      : [];
    const mergedHain = [
      ...sortedRealHain,
      ...discoveredHain,
    ].map((r) => ({ kind: "official" as const, data: r }));
    const officialSection: SearchSection | null = mergedHain.length > 0 ? {
      title: "HAIN Library",
      key: "official",
      totalCount: mergedHain.length,
      data: mergedHain.slice(0, OFFICIAL_PREVIEW),
    } : null;

    // 6. Entity order: People first if they score highest
    const showPeopleFirst = results.userScore > results.postScore + results.officialScore;
    const out: SearchSection[] = [];
    if (showPeopleFirst) {
      if (peopleSection)    out.push(peopleSection);
      if (userPostsSection) out.push(userPostsSection);
    } else {
      if (userPostsSection) out.push(userPostsSection);
      if (peopleSection)    out.push(peopleSection);
    }
    if (officialSection) out.push(officialSection);
    return out;
  }, [hasSearched, results, recentSearches, query, discoveredUsers, discoveredPosts, discoveredHain]);

  // ── Item renderer ─────────────────────────────────────────────────────────
  const renderItem = useCallback(({ item }: { item: SectionItem }) => {

    // ── Recent ──────────────────────────────────────────────────────────────
    if (item.kind === "recent") {
      const entry = item.entry;
      const isQuery = entry.type === "query";
      const label = entry.type === "query" ? entry.text : entry.type === "user" ? entry.name : entry.title;
      const image = entry.type === "query" ? null : entry.type === "user" ? entry.avatar : entry.image;
      const typeLabel =
        entry.type === "user" ? "Profile"
        : entry.type === "official" ? "HAIN Recipe"
        : entry.type === "post" ? (entry.isRecipePost ? "Recipe Post" : "Post")
        : "";
      const isRound = entry.type === "user" || (entry.type === "post" && !entry.isRecipePost);
      const fallbackIcon =
        entry.type === "user" ? "person" : entry.type === "official" ? "leaf-outline" : "restaurant-outline";
      return (
        <TouchableOpacity
          style={styles.recentRow}
          activeOpacity={0.7}
          onPress={() => openRecentEntry(entry)}
        >
          {isQuery ? (
            <View style={[styles.iconCircle, { backgroundColor: theme.bgInput }]}>
              <Ionicons name="time-outline" size={18} color={theme.textMuted} />
            </View>
          ) : image ? (
            <Image
              source={{ uri: image }}
              style={[styles.recentThumb, isRound && { borderRadius: 21 }]}
              resizeMode="cover"
            />
          ) : (
            <View style={[styles.recentThumb, styles.avatarFallback, isRound && { borderRadius: 21 }, { backgroundColor: theme.bgInput }]}>
              <Ionicons name={fallbackIcon} size={18} color={theme.textFaint} />
            </View>
          )}
          <View style={{ flex: 1 }}>
            <Text style={[styles.recentText, { color: theme.textSecondary }]} numberOfLines={1}>{label}</Text>
            {!isQuery && (
              <Text style={[styles.recentType, { color: theme.textFaint }]}>{typeLabel}</Text>
            )}
          </View>
          {openingRecent === recentSearchKey(entry) ? (
            <ActivityIndicator size="small" color={BRAND} />
          ) : (
            <TouchableOpacity
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              onPress={() => removeRecentSearch(entry)}
              accessibilityLabel={`Remove ${label} from recent searches`}
            >
              <Ionicons name="close" size={20} color={theme.textFaint} />
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      );
    }

    // ── Empty state ──────────────────────────────────────────────────────────
    if (item.kind === "empty") {
      // Welcome state — search bar is empty, no recent searches
      if (!hasSearched) {
        return (
          <View style={styles.emptyState}>
            <View style={[styles.emptyIconWrap, { backgroundColor: BRAND_LIGHT }]}>
              <Ionicons name="search" size={36} color={BRAND} />
            </View>
            <Text style={[styles.emptyTitle, { color: theme.text }]}>What are you craving?</Text>
            <Text style={[styles.emptySubtitle, { color: theme.textFaint }]}>
              Search for recipes, dishes, or people by name or username.
            </Text>
            <Text style={styles.hintLabel}>Popular searches</Text>
            <View style={styles.hintRow}>
              {[
                { label: "Adobo",    icon: "restaurant-outline" as const },
                { label: "Sinigang", icon: "restaurant-outline" as const },
                { label: "Kare-kare",icon: "restaurant-outline" as const },
                { label: "Lechon",   icon: "restaurant-outline" as const },
                { label: "People",   icon: "person-outline"     as const },
              ].map(({ label, icon }) => (
                <TouchableOpacity
                  key={label}
                  style={styles.hintChip}
                  activeOpacity={0.7}
                  onPress={() => handleRecentPress(label)}
                >
                  <Ionicons name={icon} size={13} color={BRAND} />
                  <Text style={styles.hintChipText}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        );
      }
      // No results state — searched but nothing found
      return (
        <View style={styles.emptyState}>
          <View style={[styles.emptyIconWrap, { backgroundColor: theme.bgSurface }]}>
            <Ionicons name="search-outline" size={36} color={theme.textFaint} />
          </View>
          <Text style={[styles.emptyTitle, { color: theme.text }]}>{`No results for "${query}"`}</Text>
          <Text style={[styles.emptySubtitle, { color: theme.textFaint }]}>
            Try a different keyword or check for spelling mistakes.
          </Text>
          <Text style={styles.hintLabel}>Try searching for</Text>
          <View style={styles.hintRow}>
            {[
              { label: "Adobo",    icon: "restaurant-outline" as const },
              { label: "Sinigang", icon: "restaurant-outline" as const },
              { label: "Kare-kare",icon: "restaurant-outline" as const },
              { label: "Lechon",   icon: "restaurant-outline" as const },
            ].map(({ label, icon }) => (
              <TouchableOpacity
                key={label}
                style={styles.hintChip}
                activeOpacity={0.7}
                onPress={() => handleRecentPress(label)}
              >
                <Ionicons name={icon} size={13} color={BRAND} />
                <Text style={styles.hintChipText}>{label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>
      );
    }

    // ── 6. People card ───────────────────────────────────────────────────────
    if (item.kind === "user") {
      const u           = item.data;
      const isSuggested = item.suggested === true;
      const isMe        = u.id === me?.user_id;
      const fState      = followMap[u.id] ?? { isFollowing: u.isFollowing, status: u.followStatus };
      const isPending   = fState.status === "pending";
      const isFollowing = fState.isFollowing;

      return (
        <TouchableOpacity
          style={[styles.userCard]}
          activeOpacity={0.75}
          onPress={() => openUser(u)}
        >
          {/* Avatar */}
          {u.avatar ? (
            <Image source={{ uri: u.avatar }} style={styles.avatar} />
          ) : (
            <View style={[styles.avatar, styles.avatarFallback, { backgroundColor: theme.bgInput }]}>
              <Ionicons name="person" size={22} color={theme.textFaint} />
            </View>
          )}

          {/* Info — name + subtitle */}
          <View style={styles.userInfo}>
            <View style={styles.nameRow}>
              <HighlightText
                text={u.name}
                highlight={query}
                style={[styles.userName, { color: theme.text }]}
                numberOfLines={1}
              />
              <UserBadge subscriptionTier={u.subscription_tier} />
            </View>

            {u.latestPost?.title ? (
              <Text style={[styles.userSnippet, { color: theme.textFaint }]} numberOfLines={1}>
                <Text style={{ color: ACCENT, fontWeight: "600" }}>
                  {u.latestPost.title}
                </Text>
              </Text>
            ) : (
              <Text style={[styles.userSnippet, { color: theme.textFaint }]}>
                {isFollowing ? "Following" : isSuggested ? "Suggested for you" : ""}
              </Text>
            )}
          </View>

          {/* Follow button — far right */}
          {!isMe && (
            <TouchableOpacity
              style={[
                styles.followBtn,
                (isFollowing || isPending) && [styles.followBtnActive, { backgroundColor: theme.bgInput }],
                isPending && { opacity: 0.85 },
              ]}
              activeOpacity={0.8}
              onPress={(e) => {
                e.stopPropagation();
                handleFollow(u.id, fState.status as "none" | "pending" | "accepted");
              }}
            >
              <Text
                style={[
                  styles.followBtnText,
                  (isFollowing || isPending) && [styles.followBtnTextActive, { color: theme.textSecondary }],
                ]}
              >
                {isPending ? "Requested" : isFollowing ? "Following" : "Follow"}
              </Text>
            </TouchableOpacity>
          )}
        </TouchableOpacity>
      );
    }

    // ── 6. Recipe (user post) card ───────────────────────────────────────────
    if (item.kind === "recipe") {
      const p = item.data;
      const isStandard = !p.isRecipePost;

      // ── Standard post card — avatar + name + caption ─────────────────────
      if (isStandard) {
        return (
          <TouchableOpacity
            style={styles.recipeCard}
            activeOpacity={0.75}
            onPress={() => openPost(p)}
          >
            <View style={[styles.avatarThumb, { backgroundColor: theme.bgInput }]}>
              {p.user.avatar ? (
                <Image source={{ uri: p.user.avatar }} style={styles.avatarThumbImg} resizeMode="cover" />
              ) : (
                <Ionicons name="person" size={24} color={theme.textFaint} />
              )}
            </View>
            <View style={styles.recipeInfo}>
              <HighlightText
                text={p.user.name}
                highlight={query}
                style={[styles.standardPosterName, { color: theme.text }]}
                numberOfLines={1}
              />
              {!!p.description && (
                <HighlightText
                  text={p.description}
                  highlight={query}
                  style={[styles.standardCaption, { color: theme.textSecondary }]}
                  numberOfLines={1}
                />
              )}
            </View>
            <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
          </TouchableOpacity>
        );
      }

      // ── Recipe post card — food image + title only ────────────────────────
      return (
        <TouchableOpacity
          style={styles.recipeCard}
          activeOpacity={0.75}
          onPress={() => openPost(p)}
        >
          <View style={[styles.thumb, { backgroundColor: theme.bgInput }]}>
            {p.image ? (
              <Image source={{ uri: p.image }} style={styles.thumbImg} resizeMode="cover" />
            ) : (
              <View style={[styles.thumbImg, styles.thumbFallback, { backgroundColor: theme.bgInput }]}>
                <Ionicons name="restaurant-outline" size={26} color={theme.textFaint} />
              </View>
            )}
          </View>
          <View style={styles.recipeInfo}>
            <HighlightText
              text={p.title ?? ""}
              highlight={query}
              style={[styles.recipeTitle, { color: theme.text }]}
              numberOfLines={1}
            />
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
        </TouchableOpacity>
      );
    }

    // ── Official HAIN Library card ───────────────────────────────────────────
    if (item.kind === "official") {
      const r = item.data;
      return (
        <TouchableOpacity
          style={styles.recipeCard}
          activeOpacity={0.75}
          onPress={() => openOfficial(r)}
        >
          <View style={[styles.thumb, { backgroundColor: BRAND_LIGHT }]}>
            {r.image ? (
              <Image source={{ uri: r.image }} style={styles.thumbImg} resizeMode="cover" />
            ) : (
              <View style={[styles.thumbImg, { backgroundColor: BRAND_LIGHT, alignItems: "center", justifyContent: "center" }]}>
                <Ionicons name="leaf-outline" size={26} color={BRAND} />
              </View>
            )}
          </View>
          <View style={styles.recipeInfo}>
            <HighlightText
              text={r.title}
              highlight={query}
              style={[styles.recipeTitle, { color: theme.text }]}
              numberOfLines={1}
            />
            {(r.cuisine || r.region) && (
              <Text style={[styles.recipeAuthor, { color: theme.textFaint }]} numberOfLines={1}>
                {[r.cuisine, r.region].filter(Boolean).join(" · ")}
              </Text>
            )}
            {r.cookingTime ? (
              <View style={styles.metaRow}>
                <Ionicons name="time-outline" size={12} color={theme.textFaint} />
                <Text style={[styles.metaText, { color: theme.textFaint }]}>{r.cookingTime}</Text>
              </View>
            ) : null}
          </View>
          <Ionicons name="chevron-forward" size={16} color={theme.textFaint} />
        </TouchableOpacity>
      );
    }

    return null;
  }, [query, me, followMap, handleFollow, handleRecentPress, removeRecentSearch, openRecentEntry, openingRecent, openUser, openPost, openOfficial, theme]);

  // ── Section header ────────────────────────────────────────────────────────
  const renderSectionHeader = useCallback(({ section }: { section: SearchSection }) => {
    if (!section.title || section.key === "empty") return null;

    const preview    = section.key === "recipes" ? POSTS_PREVIEW : section.key === "official" ? OFFICIAL_PREVIEW : null;
    const canViewAll = preview !== null && section.totalCount >= preview;

    return (
      <View style={[styles.sectionHeader, { backgroundColor: theme.bg }]}>
        <Text style={[styles.sectionLabel, { color: theme.textMuted }]}>{section.title}</Text>
        {section.key === "recent" && (
          <TouchableOpacity onPress={clearAllRecentSearches}>
            <Text style={styles.accentBtn}>Clear All</Text>
          </TouchableOpacity>
        )}
        {section.key === "people" && section.totalCount > 3 && (
          <TouchableOpacity onPress={() => navigation.navigate("SearchAllPosts", { query, tab: "people" })}>
            <Text style={styles.accentBtn}>View All ({section.totalCount})</Text>
          </TouchableOpacity>
        )}
        {canViewAll && section.key === "recipes" && (
          <TouchableOpacity onPress={() => navigation.navigate("SearchAllPosts", { query })}>
            <Text style={styles.accentBtn}>View All ({section.totalCount})</Text>
          </TouchableOpacity>
        )}
        {canViewAll && section.key === "official" && (
          <TouchableOpacity onPress={() => navigation.navigate("SearchAllHain", { query })}>
            <Text style={styles.accentBtn}>View All ({section.totalCount})</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }, [clearAllRecentSearches, navigation, query]);

  const renderSeparator = useCallback(() => <View style={[styles.separator, { backgroundColor: theme.borderSubtle }]} />, [theme]);

  // ─────────────────────────────────────────────────────────────────────────
  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.bg }]} edges={["top"]}>

      {/* ── Search Bar ── */}
      <View style={[styles.searchBarRow, { borderBottomColor: theme.border }]}>
        <TouchableOpacity
          onPress={() => navigation.goBack()}
          style={styles.backBtn}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Ionicons name="arrow-back" size={24} color={theme.textSecondary} />
        </TouchableOpacity>

        <View style={[styles.inputWrap, { backgroundColor: theme.bgInput }]}>
          <Ionicons name="search" size={18} color={theme.textFaint} />
          <TextInput
            ref={inputRef}
            style={[styles.textInput, { color: theme.text }]}
            placeholder="Search recipes, people..."
            placeholderTextColor={theme.textFaint}
            value={query}
            onChangeText={handleChangeText}
            onSubmitEditing={handleSubmitSearch}
            returnKeyType="search"
            autoCapitalize="none"
            autoCorrect={false}
          />
          {query.length > 0 && (
            <TouchableOpacity onPress={handleClearInput}>
              <Ionicons name="close-circle" size={20} color={theme.textFaint} />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* ── Body ── */}
      {isSearching ? (
        <SkeletonList count={8} avatar={44} />
      ) : searchError ? (
        <View style={styles.errorWrap}>
          <Ionicons name="cloud-offline-outline" size={40} color="#f87171" />
          <Text style={[styles.errorTitle, { color: theme.text }]}>Could not reach the server</Text>
          <Text style={[styles.errorMsg, { color: theme.textMuted }]}>{searchError}</Text>
          <TouchableOpacity
            style={styles.retryBtn}
            onPress={() => runSearch(query)}
          >
            <Text style={styles.retryBtnText}>Retry</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <SectionList<SectionItem, SearchSection>
          sections={sections}
          keyExtractor={(item, index) => {
            if (item.kind === "recent")   return `recent-${recentSearchKey(item.entry)}`;
            if (item.kind === "empty")    return "empty";
            if (item.kind === "user")     return `user-${item.data.id}`;
            if (item.kind === "recipe")   return `recipe-${item.data.id}`;
            if (item.kind === "official") return `official-${item.data.id}`;
            return String(index);
          }}
          renderItem={renderItem}
          renderSectionHeader={renderSectionHeader}
          ItemSeparatorComponent={renderSeparator}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
          stickySectionHeadersEnabled={false}
        />
      )}
    </SafeAreaView>
  );
};

// ─── Styles ───────────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#fff" }, // overridden inline with theme

  // Search bar
  searchBarRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9", // overridden inline with theme
    gap: 8,
  },
  backBtn: { padding: 6 },
  inputWrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#f1f5f9", // overridden inline with theme
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 10,
    gap: 8,
  },
  textInput: { flex: 1, fontSize: 15, color: "#1f2937" }, // overridden inline with theme

  // Loading
  loadingWrap: { flex: 1, alignItems: "center", justifyContent: "center" },
  listContent: { paddingBottom: 40 },

  // Section header
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 16,
    paddingTop: 20,
    paddingBottom: 6,
    backgroundColor: "#fff",
  },
  sectionLabel: {
    fontSize: 13,
    fontWeight: "600",
    color: "#6b7280",
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  accentBtn: { fontSize: 13, fontWeight: "600", color: ACCENT },

  separator: { height: 1, backgroundColor: "#f9fafb", marginHorizontal: 16 },

  // Recent row
  recentRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  recentText: { fontSize: 15, color: "#374151" },
  recentType: { fontSize: 12, marginTop: 1 },
  recentThumb: { width: 42, height: 42, borderRadius: 10 },

  // People card
  userCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  avatarFallback: {
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  userInfo: { flex: 1 },
  nameRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap" },
  userName: { fontSize: 15, fontWeight: "700", color: "#1f2937", flexShrink: 1 },
  userSnippet: { fontSize: 13, color: "#9ca3af", marginTop: 2 },
  followBtn: {
    backgroundColor: BRAND,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 7,
  },
  followBtnActive: { backgroundColor: "#f1f5f9" },
  followBtnText: { color: "#fff", fontSize: 13, fontWeight: "600" },
  followBtnTextActive: { color: "#374151" },

  // Recipe card
  recipeCard: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  thumb: {
    width: 56,
    height: 56,
    borderRadius: 10,
    overflow: "hidden",
    backgroundColor: "#f1f5f9",
  },
  thumbImg: { width: 56, height: 56 },
  thumbFallback: {
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
  },
  recipeInfo: { flex: 1 },
  recipeTitle: { fontSize: 15, fontWeight: "600", color: "#1f2937" },
  recipeAuthor: { fontSize: 13, color: "#9ca3af", marginTop: 2 },
  avatarThumb: {
    width: 56,
    height: 56,
    borderRadius: 28,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
  },
  avatarThumbImg: { width: 56, height: 56, borderRadius: 28 },
  standardPosterName: { fontSize: 14, fontWeight: "700", color: "#1f2937" },
  standardCaption: { fontSize: 13, color: "#4b5563", marginTop: 2 },
  metaRow: { flexDirection: "row", alignItems: "center", marginTop: 3, gap: 3 },
  metaText: { fontSize: 12, color: "#9ca3af" },
  tagText: { fontSize: 12, color: "#d1d5db", flexShrink: 1 },
  officialRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  hainBadge: {
    backgroundColor: BRAND_LIGHT,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
  },
  hainBadgeText: { color: BRAND, fontSize: 9, fontWeight: "700" },

  // Error state
  errorWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    gap: 10,
  },
  errorTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#1f2937",
    textAlign: "center",
  },
  errorMsg: {
    fontSize: 13,
    color: "#6b7280",
    textAlign: "center",
  },
  retryBtn: {
    marginTop: 8,
    backgroundColor: BRAND,
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 10,
  },
  retryBtnText: {
    color: "#fff",
    fontWeight: "600",
    fontSize: 14,
  },

  // Hint chips
  hintLabel: {
    fontSize: 12,
    fontWeight: "600",
    color: "#9ca3af",
    textTransform: "uppercase",
    letterSpacing: 0.5,
    marginTop: 20,
    marginBottom: 4,
  },
  hintRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginTop: 16,
  },
  hintChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: BRAND_LIGHT,
    borderRadius: 20,
    paddingHorizontal: 14,
    paddingVertical: 7,
  },
  hintChipText: {
    fontSize: 13,
    fontWeight: "600",
    color: BRAND,
  },

  // Empty state
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 64,
    paddingHorizontal: 24,
  },
  emptyIconWrap: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: "#f1f5f9",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: { fontSize: 17, fontWeight: "600", color: "#1f2937", textAlign: "center" },
  emptySubtitle: { fontSize: 14, color: "#9ca3af", marginTop: 6, textAlign: "center" },
});

export default SearchScreen;
