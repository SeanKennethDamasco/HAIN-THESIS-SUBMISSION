import React, { useState, useMemo } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  ScrollView,
  Linking,
  LayoutAnimation,
  Platform,
  UIManager,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useNavigation, useFocusEffect } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { useUIStore } from "../../store/uiStore";

if (Platform.OS === "android") {
  UIManager.setLayoutAnimationEnabledExperimental?.(true);
}

// ─── Data ────────────────────────────────────────────────────────────────────

type Category = "All" | "Account" | "Payment" | "Privacy" | "Recipes";

interface FAQ {
  id: string;
  question: string;
  answer: string;
  category: Exclude<Category, "All">;
}

const CATEGORIES: Category[] = ["All", "Account", "Payment", "Privacy", "Recipes"];

const FAQS: FAQ[] = [
  {
    id: "1",
    question: "How can I generate a meal?",
    answer:
      "In the meal suggestion module, you can generate a meal by adding an item to your pantry and click generate recipe or refresh the app.",
    category: "Recipes",
  },
  {
    id: "2",
    question: "How can I save my favorite recipe?",
    answer:
      "Open any recipe and tap the bookmark icon in the top-right corner. You can find all saved recipes in your Profile under the Saved Recipes tab.",
    category: "Recipes",
  },
  {
    id: "3",
    question: "How to add an item to my pantry?",
    answer:
      "Go to the Pantry tab, tap the + button, then search or scan the barcode of your ingredient. Set the quantity and expiry date, then tap Save.",
    category: "Recipes",
  },
  {
    id: "4",
    question: "How to create a meal plan?",
    answer:
      "Navigate to the Meal Plan tab and tap on any day. You can assign breakfast, lunch, and dinner slots and pick from your saved recipes or generate new ones.",
    category: "Recipes",
  },
  {
    id: "5",
    question: "Where can I ask further about a dish?",
    answer:
      "You can ask HAIN's AI assistant any question about a dish — ingredients, nutrition, cooking tips, and more. Find it via the chat icon on the home screen.",
    category: "Recipes",
  },
  {
    id: "6",
    question: "How do I update my profile information?",
    answer:
      "Go to Profile → Settings (gear icon) → Update Profiles. You can change your display name, bio, gender, address, and profile photo.",
    category: "Account",
  },
  {
    id: "7",
    question: "How do I change my password?",
    answer:
      "Go to Profile → Settings → Security & Password. Enter your current password, then your new password twice, and tap Create New Password.",
    category: "Account",
  },
  {
    id: "8",
    question: "How do I delete my account?",
    answer:
      "To request account deletion, please contact our support team at support@haintechnology.com. We will process your request within 7 business days.",
    category: "Account",
  },
  {
    id: "9",
    question: "What payment methods are accepted?",
    answer:
      "We accept major credit and debit cards (Visa, Mastercard), GCash, and PayMaya for HAIN Pro subscriptions.",
    category: "Payment",
  },
  {
    id: "10",
    question: "How do I cancel my subscription?",
    answer:
      "You can cancel your HAIN Pro subscription at any time from the Payment Settings screen. Your access will remain until the end of the billing period.",
    category: "Payment",
  },
  {
    id: "11",
    question: "Is my personal data safe?",
    answer:
      "Yes. HAIN uses industry-standard encryption for all data in transit and at rest. We never sell your personal data to third parties. See our Privacy Policy for full details.",
    category: "Privacy",
  },
  {
    id: "12",
    question: "What data does HAIN collect?",
    answer:
      "We collect your profile info, food preferences, pantry items, and usage patterns to personalise your experience. You can review and delete your data at any time.",
    category: "Privacy",
  },
];

interface ContactItem {
  id: string;
  icon: React.ComponentProps<typeof Ionicons>["name"];
  title: string;
  detail?: string;
  onPress?: () => void;
}

const CONTACTS: ContactItem[] = [
  {
    id: "support",
    icon: "headset-outline",
    title: "Customer Service",
    detail: "support@haintechnology.com",
    onPress: () => Linking.openURL("mailto:support@haintechnology.com"),
  },
  {
    id: "website",
    icon: "globe-outline",
    title: "Website",
    detail: "https://www.haintechnology.com",
    onPress: () => Linking.openURL("https://www.haintechnology.com"),
  },
];

// ─── Component ───────────────────────────────────────────────────────────────

export default function HelpSupportScreen() {
  const navigation = useNavigation();
  const setTabBarHidden = useUIStore((s) => s.setTabBarHidden);

  const [search, setSearch] = useState("");
  const [activeCategory, setActiveCategory] = useState<Category>("All");
  const [expandedFaq, setExpandedFaq] = useState<string | null>(null);
  const [expandedContact, setExpandedContact] = useState<string | null>(null);

  useFocusEffect(
    React.useCallback(() => {
      setTabBarHidden(true);
      return () => setTabBarHidden(false);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []),
  );

  const filtered = useMemo(() => {
    return FAQS.filter((faq) => {
      const matchesCategory =
        activeCategory === "All" || faq.category === activeCategory;
      const matchesSearch =
        search.trim() === "" ||
        faq.question.toLowerCase().includes(search.toLowerCase()) ||
        faq.answer.toLowerCase().includes(search.toLowerCase());
      return matchesCategory && matchesSearch;
    });
  }, [activeCategory, search]);

  const toggleFaq = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedFaq((prev) => (prev === id ? null : id));
  };

  const toggleContact = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedContact((prev) => (prev === id ? null : id));
  };

  return (
    <SafeAreaView className="flex-1 bg-gray-50">
      {/* Header */}
      <View
        className="flex-row items-center px-4 bg-gray-50"
        style={{ paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#e5e7eb" }}
      >
        <TouchableOpacity onPress={() => navigation.goBack()} className="mr-3">
          <Ionicons name="arrow-back" size={26} color="#111827" />
        </TouchableOpacity>
        <Text style={{ fontSize: 20, fontWeight: "700", color: "#111827" }}>
          Help Center
        </Text>
      </View>

      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingBottom: 40, paddingTop: 16 }}
      >
        {/* Greeting */}
        <View className="px-5 mb-6">
          <Text className="font-bold text-[#194132] leading-tight" style={{ fontSize: 21.5 }}>
            Hello, how can I help you?
          </Text>
        </View>

        {/* Search */}
        <View className="mx-5 mb-5 flex-row items-center bg-white rounded-2xl border border-gray-200 px-4 h-12 shadow-sm">
          <Ionicons name="search-outline" size={18} color="#9ca3af" />
          <TextInput
            className="flex-1 text-base text-gray-700 ml-2"
            placeholder="Search most asked questions..."
            placeholderTextColor="#9ca3af"
            value={search}
            onChangeText={setSearch}
            returnKeyType="search"
          />
          {search.length > 0 && (
            <TouchableOpacity onPress={() => setSearch("")}>
              <Ionicons name="close-circle" size={18} color="#9ca3af" />
            </TouchableOpacity>
          )}
        </View>

        {/* Category chips */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: 20, gap: 8 }}
          className="mb-5"
        >
          {CATEGORIES.map((cat) => {
            const active = activeCategory === cat;
            return (
              <TouchableOpacity
                key={cat}
                onPress={() => setActiveCategory(cat)}
                className={`px-5 py-2 rounded-full border ${
                  active
                    ? "bg-[#194132] border-[#194132]"
                    : "bg-white border-gray-200"
                }`}
              >
                <Text
                  className={`text-base font-medium ${
                    active ? "text-white" : "text-gray-600"
                  }`}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {/* FAQ accordion */}
        <View className="mx-5 bg-white rounded-2xl border border-gray-100 shadow-sm mb-5 overflow-hidden">
          {filtered.length === 0 ? (
            <View className="py-10 items-center">
              <Ionicons name="search-outline" size={36} color="#d1d5db" />
              <Text className="text-gray-400 mt-3 text-base">No results found</Text>
            </View>
          ) : (
            filtered.map((faq, index) => {
              const isOpen = expandedFaq === faq.id;
              const isLast = index === filtered.length - 1;
              return (
                <View
                  key={faq.id}
                  className={!isLast ? "border-b border-gray-100" : ""}
                >
                  <TouchableOpacity
                    onPress={() => toggleFaq(faq.id)}
                    className="flex-row items-center justify-between px-4 py-4"
                    activeOpacity={0.7}
                  >
                    <Text className="flex-1 text-base font-medium text-gray-800 pr-3">
                      {faq.question}
                    </Text>
                    <Ionicons
                      name={isOpen ? "chevron-up" : "chevron-down"}
                      size={18}
                      color="#6b7280"
                    />
                  </TouchableOpacity>
                  {isOpen && (
                    <View className="px-4 pb-4">
                      <Text className="text-base text-gray-500 leading-6">
                        {faq.answer}
                      </Text>
                    </View>
                  )}
                </View>
              );
            })
          )}
        </View>

        {/* Contact / Website */}
        <View className="mx-5 bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
          {CONTACTS.map((item, index) => {
            const isOpen = expandedContact === item.id;
            const isLast = index === CONTACTS.length - 1;
            return (
              <View
                key={item.id}
                className={!isLast ? "border-b border-gray-100" : ""}
              >
                <TouchableOpacity
                  onPress={() => toggleContact(item.id)}
                  className="flex-row items-center justify-between px-4 py-4"
                  activeOpacity={0.7}
                >
                  <View className="flex-row items-center gap-3">
                    <Ionicons name={item.icon} size={22} color="#6b7280" />
                    <Text className="text-base font-medium text-gray-800">
                      {item.title}
                    </Text>
                  </View>
                  <Ionicons
                    name={isOpen ? "chevron-up" : "chevron-down"}
                    size={18}
                    color="#6b7280"
                  />
                </TouchableOpacity>
                {isOpen && item.detail && (
                  <TouchableOpacity
                    onPress={item.onPress}
                    className="px-4 pb-4 flex-row items-center gap-2"
                  >
                    <View className="w-2 h-2 rounded-full bg-[#194132]" />
                    <Text className="text-base text-[#194132] underline">
                      {item.detail}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
