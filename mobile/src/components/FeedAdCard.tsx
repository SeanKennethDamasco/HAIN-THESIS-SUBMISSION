import React, { useEffect, useRef, useState } from "react";
import { Linking, View, TouchableOpacity } from "react-native";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { LinearGradient } from "expo-linear-gradient";
import Text from "./Text";
import Image from "./CachedImage";
import { openPlans } from "../utils/planUpsell";
import { feedApi, FeedAd } from "../api/feedApi";

/**
 * Newsfeed ad for Freemium (Table 2: "Newsfeed: Ads — Freemium yes, Basic
 * and Pro ad-free"). FeedScreen shows one after every few posts.
 *
 * Ads come from the admin panel (table feed_ads, GET /feed/ads). When none
 * are live — or they can't be loaded — the built-in HAIN plan ads below are
 * shown instead, over a photo of a dish from HAIN's recipe library.
 */

type Ad = {
  key: string;
  plan: "basic" | "pro";
  headline: string;
  body: string;
  cta: string;
  price: string;
};

const ADS: Ad[] = [
  {
    key: "ad-free",
    plan: "basic",
    headline: "Cook without the ads",
    body: "50 AI recipe ideas a week, room for 75 pantry items, and no ads in your feed.",
    cta: "See Basic",
    price: "₱99/mo",
  },
  {
    key: "pro-unlimited",
    plan: "pro",
    headline: "Unlimited everything",
    body: "AI recipes, meal plans, Ino and your food log, with no limits at all.",
    cta: "Try Pro",
    price: "₱149/mo",
  },
  {
    key: "meal-plans",
    plan: "basic",
    headline: "Plan the whole week",
    body: "Unlimited AI meal plans and up to 7 dishes in every meal slot.",
    cta: "See Basic",
    price: "₱99/mo",
  },
];

const GREEN = "#194132";
const CARD_HEIGHT = 330;

// Dish photos from HAIN's library, fetched once for every ad card.
type Photo = { uri: string; title: string };
let photos: Photo[] | null = null;
let loading: Promise<Photo[]> | null = null;
function loadPhotos(): Promise<Photo[]> {
  if (photos) return Promise.resolve(photos);
  if (!loading) {
    loading = feedApi
      .discoverHainRecipes(12)
      .then((list) => {
        photos = list
          .filter((r) => typeof r.image === "string" && r.image.startsWith("http"))
          .map((r) => ({ uri: r.image as string, title: r.title }));
        return photos;
      })
      .catch(() => {
        loading = null; // try again next time
        return [];
      });
  }
  return loading;
}

// Admin-panel ads, fetched once and refreshed every few minutes.
const ADS_TTL_MS = 10 * 60 * 1000;
let adminAds: { list: FeedAd[]; at: number } | null = null;
let adminLoading: Promise<FeedAd[]> | null = null;
function loadAdminAds(): Promise<FeedAd[]> {
  if (adminAds && Date.now() - adminAds.at < ADS_TTL_MS) return Promise.resolve(adminAds.list);
  if (!adminLoading) {
    adminLoading = feedApi
      .getFeedAds()
      .then((list) => {
        adminAds = { list, at: Date.now() };
        return list;
      })
      .catch(() => adminAds?.list ?? [])
      .finally(() => {
        adminLoading = null;
      });
  }
  return adminLoading;
}
// Each admin ad's impression is counted once per app session.
const counted = new Set<string>();

function HainAvatar({ logoUrl }: { logoUrl?: string | null }) {
  if (logoUrl) {
    return (
      <Image
        source={{ uri: logoUrl }}
        style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: "#eef2f0" }}
        contentFit="cover"
      />
    );
  }
  return (
    <View
      style={{
        width: 46,
        height: 46,
        borderRadius: 23,
        backgroundColor: GREEN,
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
      }}
    >
      <Image source={require("../../assets/images/hain_logo_smile.png")} style={{ width: 36, height: 36 }} contentFit="contain" />
    </View>
  );
}

/** What the card shows, from either an admin ad or a built-in one. */
type CardContent = {
  key: string;
  advertiser: string;
  logoUrl: string | null;
  badge: string | null;
  title: string;
  body: string | null;
  cta: string;
  price: string | null;
  photo: Photo | null;
  showAiLabel: boolean;
};

export default function FeedAdCard({ slot }: { slot: number }) {
  const navigation = useNavigation<any>();
  const [photoList, setPhotoList] = useState<Photo[]>(photos ?? []);
  const [ads, setAds] = useState<FeedAd[]>(adminAds?.list ?? []);
  const [photoFailed, setPhotoFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    loadAdminAds().then((list) => alive && setAds(list));
    loadPhotos().then((list) => alive && setPhotoList(list));
    return () => {
      alive = false;
    };
  }, []);

  const adminAd = ads.length ? ads[slot % ads.length] : null;
  const ad = ADS[slot % ADS.length];
  const libraryPhoto = !photoFailed && photoList.length ? photoList[slot % photoList.length] : null;

  const card: CardContent = adminAd
    ? {
        key: adminAd.ad_id,
        advertiser: adminAd.advertiser_name || "HAIN",
        logoUrl: adminAd.advertiser_logo_url,
        badge: adminAd.badge,
        title: adminAd.title,
        body: adminAd.body,
        cta: adminAd.cta_label || "Learn more",
        price: adminAd.price_text,
        photo: photoFailed ? null : { uri: adminAd.image_url, title: "" },
        showAiLabel: false,
      }
    : {
        key: ad.key,
        advertiser: "HAIN",
        logoUrl: null,
        badge: ad.plan === "pro" ? "HAIN PRO" : "HAIN BASIC",
        title: ad.headline,
        body: ad.body,
        cta: ad.cta,
        price: ad.price,
        photo: libraryPhoto,
        showAiLabel: true,
      };
  const photo = card.photo;

  // Reporting for admin ads: one impression per session, every tap.
  const reported = useRef(false);
  useEffect(() => {
    if (!adminAd || reported.current || counted.has(adminAd.ad_id)) return;
    reported.current = true;
    counted.add(adminAd.ad_id);
    feedApi.trackFeedAd(adminAd.ad_id, "impression");
  }, [adminAd]);

  const onPress = () => {
    if (!adminAd) {
      openPlans(ad.plan);
      return;
    }
    feedApi.trackFeedAd(adminAd.ad_id, "click");
    const value = adminAd.action_value ?? "";
    if (adminAd.action_type === "url" && /^https:\/\//i.test(value)) {
      Linking.openURL(value).catch(() => {});
    } else if (adminAd.action_type === "recipe" && value) {
      navigation.navigate("OfficialRecipeDetail", { recipeId: value });
    } else {
      openPlans(value === "pro" ? "pro" : "basic");
    }
  };

  return (
    <View
      className="bg-white dark:bg-[#0f0f0f] border-t border-gray-100 dark:border-[#1c1c1e]"
      accessibilityLabel={`Sponsored: ${card.title}`}
    >
      {/* Header, shaped like a post's */}
      <View className="flex-row items-center px-5 pt-5 pb-4">
        <HainAvatar logoUrl={card.logoUrl} />
        <View className="ml-3 flex-1">
          <Text className="text-base font-semibold text-primary-800 dark:text-white" numberOfLines={1}>
            {card.advertiser}
          </Text>
          <Text className="text-sm text-gray-400 dark:text-[#8e8e93] mt-0.5">Sponsored</Text>
        </View>
      </View>

      {/* Creative: dish photo with the message over a dark fade */}
      <TouchableOpacity
        activeOpacity={0.92}
        onPress={onPress}
        style={{ marginHorizontal: 20, height: CARD_HEIGHT, borderRadius: 24, overflow: "hidden", backgroundColor: GREEN }}
      >
        {photo && (
          <Image
            source={{ uri: photo.uri }}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
            contentFit="cover"
            onError={() => setPhotoFailed(true)}
          />
        )}
        <LinearGradient
          colors={photo ? ["rgba(10,28,20,0.05)", "rgba(10,28,20,0.35)", "rgba(10,28,20,0.94)"] : [GREEN, "#123226"]}
          locations={photo ? [0, 0.42, 0.82] : [0, 1]}
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
        />

        {/* Top: tag and what's pictured */}
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 }}>
          {card.badge ? (
          <View
            style={{
              borderRadius: 999,
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.55)",
              paddingHorizontal: 11,
              paddingVertical: 5,
              backgroundColor: "rgba(0,0,0,0.18)",
            }}
          >
            <Text style={{ color: "#fff", fontSize: 11, fontWeight: "800", letterSpacing: 1.2 }}>
              {card.badge.toUpperCase()}
            </Text>
          </View>
          ) : (
            <View />
          )}
          {photo && !!photo.title && (
            <Text numberOfLines={1} style={{ color: "rgba(255,255,255,0.85)", fontSize: 11, maxWidth: "55%" }}>
              Pictured: {photo.title}
            </Text>
          )}
        </View>

        {/* Bottom: message + call to action */}
        <View style={{ position: "absolute", left: 0, right: 0, bottom: 0, padding: 18 }}>
          {card.showAiLabel && (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5, marginBottom: 6 }}>
              <Ionicons name="sparkles" size={13} color="#9fe3c2" />
              <Text style={{ color: "#9fe3c2", fontSize: 12, fontWeight: "700", letterSpacing: 0.4 }}>AI-powered cooking</Text>
            </View>
          )}
          <Text style={{ color: "#fff", fontSize: 23, fontWeight: "800", lineHeight: 28 }} numberOfLines={2}>
            {card.title}
          </Text>
          {!!card.body && (
            <Text style={{ color: "rgba(255,255,255,0.85)", fontSize: 14, lineHeight: 20, marginTop: 6 }} numberOfLines={3}>
              {card.body}
            </Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
                backgroundColor: "#fff",
                borderRadius: 999,
                paddingHorizontal: 16,
                paddingVertical: 10,
              }}
            >
              <Text style={{ color: GREEN, fontSize: 14, fontWeight: "800" }}>{card.cta}</Text>
              <Ionicons name="arrow-forward" size={15} color={GREEN} />
            </View>
            {!!card.price && (
              <Text style={{ color: "rgba(255,255,255,0.9)", fontSize: 13.5, fontWeight: "600" }}>{card.price}</Text>
            )}
          </View>
        </View>
      </TouchableOpacity>

      {/* Why am I seeing this */}
      <View className="flex-row items-center justify-between px-5 pt-3 pb-5">
        <Text className="text-xs text-gray-400 dark:text-[#8e8e93]">Ads show on the Freemium plan</Text>
        <TouchableOpacity onPress={() => openPlans("basic")} hitSlop={8} activeOpacity={0.7}>
          <Text className="text-xs font-semibold text-primary-700 dark:text-[#8fd3b6]">Remove ads</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
