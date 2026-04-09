import React, { useState } from "react";
import {
  View,
  Text,
  TouchableOpacity,
  ScrollView,
  TextInput,
  Image,
  Alert,
  ActivityIndicator,
  Platform,
  KeyboardAvoidingView,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { useNavigation } from "@react-navigation/native";
import { feedApi } from "../../api/feedApi";
import { uploadApi } from "../../api/uploadApi";
import { useFeedStore } from "../../store/feedStore";

const VISIBILITY_OPTIONS = [
  {
    value: "public" as const,
    label: "Public",
    desc: "Anyone can see this post",
    icon: require("../../../assets/images/globe-thin.png"),
  },
  {
    value: "followers" as const,
    label: "Followers",
    desc: "Only accepted followers",
    icon: require("../../../assets/images/followers-thin.png"),
  },
  {
    value: "private" as const,
    label: "Private",
    desc: "Only you",
    icon: require("../../../assets/images/lock-thin.png"),
  },
];

const CreatePostScreen = () => {
  const navigation = useNavigation();
  const { fetchFeed } = useFeedStore();

  const [postTitle, setPostTitle] = useState("");
  const [postCaption, setPostCaption] = useState("");
  const [postIngredients, setPostIngredients] = useState<
    { name: string; amount: string }[]
  >([{ name: "", amount: "" }]);
  const [postInstructions, setPostInstructions] = useState<string[]>([""]);
  const [postMedia, setPostMedia] = useState<{
    uri: string;
    type: "image" | "video";
  } | null>(null);
  const [creatingPost, setCreatingPost] = useState(false);
  const [postMode, setPostMode] = useState<"simple" | "recipe">("simple");
  const [postVisibility, setPostVisibility] = useState<
    "public" | "followers" | "private"
  >("public");
  const [showVisibilityPicker, setShowVisibilityPicker] = useState(false);

  const validIngredients = postIngredients.filter((i) => i.name.trim());
  const validInstructions = postInstructions.filter((s) => s.trim());
  const isRecipeMode = postMode === "recipe";
  const isPostEnabled = isRecipeMode
    ? !!(
        postTitle.trim() &&
        postMedia &&
        validIngredients.length > 0 &&
        validInstructions.length > 0
      )
    : postCaption.trim().length > 0;

  const pickMedia = async () => {
    const { status } =
      await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      Alert.alert(
        "Permission needed",
        "Please allow access to your media library.",
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images", "videos"],
      allowsEditing: false,
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      const asset = result.assets[0];
      const isVideo = asset.type === "video";
      if (isVideo) {
        if (asset.duration && asset.duration > 300000) {
          Alert.alert(
            "Video too long",
            "Please select a video that is 5 minutes or shorter.",
          );
          return;
        }
        const ext = asset.uri.split(".").pop()?.toLowerCase();
        if (ext && !["mp4", "mov"].includes(ext)) {
          Alert.alert("Unsupported format", "Please select an MP4 video.");
          return;
        }
      } else {
        const ext = asset.uri.split(".").pop()?.toLowerCase();
        if (ext && !["jpg", "jpeg", "png"].includes(ext)) {
          Alert.alert(
            "Unsupported format",
            "Please select a PNG or JPEG image.",
          );
          return;
        }
      }
      setPostMedia({ uri: asset.uri, type: isVideo ? "video" : "image" });
    }
  };

  const addIngredient = () =>
    setPostIngredients((prev) => [...prev, { name: "", amount: "" }]);

  const removeIngredient = (index: number) => {
    if (postIngredients.length === 1) return;
    setPostIngredients((prev) => prev.filter((_, i) => i !== index));
  };

  const updateIngredient = (
    index: number,
    field: "name" | "amount",
    value: string,
  ) => {
    setPostIngredients((prev) =>
      prev.map((item, i) =>
        i === index ? { ...item, [field]: value } : item,
      ),
    );
  };

  const addInstruction = () =>
    setPostInstructions((prev) => [...prev, ""]);

  const removeInstruction = (index: number) => {
    if (postInstructions.length === 1) return;
    setPostInstructions((prev) => prev.filter((_, i) => i !== index));
  };

  const updateInstruction = (index: number, value: string) => {
    setPostInstructions((prev) =>
      prev.map((item, i) => (i === index ? value : item)),
    );
  };

  const handleCreatePost = async () => {
    if (creatingPost) return;

    if (isRecipeMode && !isPostEnabled) {
      Alert.alert(
        "Almost There!",
        "Sharing a recipe? Make sure to include a recipe name, a photo, all ingredients, and the cooking steps so others can try it too!",
      );
      return;
    }

    if (!isPostEnabled) return;

    setCreatingPost(true);
    try {
      let imageUrl: string | null = null;
      let videoUrl: string | null = null;

      if (postMedia) {
        try {
          if (postMedia.type === "video") {
            const uploadResult = await uploadApi.uploadVideo(postMedia.uri);
            videoUrl = uploadResult.url;
          } else {
            const uploadResult = await uploadApi.uploadImage(postMedia.uri);
            imageUrl = uploadResult.url;
          }
        } catch (uploadError) {
          console.error("Media upload error:", uploadError);
          Alert.alert(
            "Upload Error",
            "Failed to upload media. Please try again.",
          );
          setCreatingPost(false);
          return;
        }
      }

      const tags = validIngredients.map((i) => i.name.trim());

      await feedApi.createPost({
        title: isRecipeMode ? postTitle.trim() || null : null,
        description: postCaption.trim() || null,
        image: imageUrl,
        video: videoUrl,
        tags,
        ingredients: validIngredients.length > 0 ? validIngredients : null,
        instructions: validInstructions.length > 0 ? validInstructions : null,
        visibility: postVisibility,
      });

      await fetchFeed(true);
      navigation.goBack();
    } catch (error) {
      console.error("Error creating post:", error);
      Alert.alert("Error", "Failed to create post. Please try again.");
    } finally {
      setCreatingPost(false);
    }
  };

  const currentVisibility = VISIBILITY_OPTIONS.find(
    (o) => o.value === postVisibility,
  )!;

  return (
    <SafeAreaView className="flex-1 bg-white" edges={["top"]}>
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={{ flex: 1 }}
      >
        {/* ── Header ── */}
        <View className="flex-row items-center justify-between px-6 py-5">
          <TouchableOpacity onPress={() => navigation.goBack()} activeOpacity={0.6}>
            <Text className="text-base text-gray-400">Cancel</Text>
          </TouchableOpacity>

          <Text className="text-base font-semibold text-gray-900">
            New Post
          </Text>

          <TouchableOpacity
            onPress={handleCreatePost}
            disabled={creatingPost}
            activeOpacity={0.6}
            style={{ opacity: isPostEnabled ? 1 : 0.3 }}
          >
            {creatingPost ? (
              <ActivityIndicator size="small" color="#194132" />
            ) : (
              <Text className="text-base font-semibold text-primary-800">
                Share
              </Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ── Tab Switcher ── */}
        <View className="flex-row px-6 pb-4">
          <TouchableOpacity
            onPress={() => setPostMode("simple")}
            activeOpacity={0.7}
            className="mr-7"
          >
            <Text
              style={{ fontSize: 15 }}
              className={`font-semibold ${postMode === "simple" ? "text-gray-900" : "text-gray-300"}`}
            >
              Post
            </Text>
            {postMode === "simple" && (
              <View className="h-0.5 bg-gray-900 rounded-full mt-1.5" />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setPostMode("recipe")}
            activeOpacity={0.7}
          >
            <Text
              style={{ fontSize: 15 }}
              className={`font-semibold ${postMode === "recipe" ? "text-gray-900" : "text-gray-300"}`}
            >
              Recipe
            </Text>
            {postMode === "recipe" && (
              <View className="h-0.5 bg-gray-900 rounded-full mt-1.5" />
            )}
          </TouchableOpacity>
        </View>

        {/* ── Divider ── */}
        <View className="h-px bg-gray-100" />

        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={{ paddingBottom: 60 }}
        >
          {/* ── Media Area ── */}
          {postMedia ? (
            <View>
              {postMedia.type === "image" ? (
                <Image
                  source={{ uri: postMedia.uri }}
                  style={{ width: "100%", height: 340 }}
                  resizeMode="cover"
                />
              ) : (
                <View
                  style={{ height: 340 }}
                  className="bg-gray-50 items-center justify-center"
                >
                  <View className="w-16 h-16 rounded-full bg-primary-700 items-center justify-center">
                    <Ionicons name="videocam" size={28} color="white" />
                  </View>
                  <Text className="text-sm text-gray-400 mt-3">
                    Video selected
                  </Text>
                </View>
              )}
              {/* Remove media */}
              <TouchableOpacity
                onPress={() => setPostMedia(null)}
                className="absolute top-4 right-4 w-9 h-9 rounded-full bg-black/50 items-center justify-center"
              >
                <Ionicons name="close" size={18} color="white" />
              </TouchableOpacity>
              {/* Change media */}
              <TouchableOpacity
                onPress={pickMedia}
                className="absolute bottom-4 right-4 flex-row items-center bg-black/50 px-3 py-1.5 rounded-full"
              >
                <Ionicons name="images-outline" size={14} color="white" />
                <Text className="text-white text-xs font-medium ml-1.5">
                  Change
                </Text>
              </TouchableOpacity>
            </View>
          ) : (
            <TouchableOpacity
              onPress={pickMedia}
              activeOpacity={0.6}
              style={{ height: 280 }}
              className="items-center justify-center bg-gray-50"
            >
              <Ionicons name="add" size={36} color="#d1d5db" />
              <Text className="text-gray-400 text-sm mt-3">
                Add photo or video
              </Text>
              <Text className="text-gray-300 text-xs mt-1">
                PNG, JPEG · MP4 up to 5 min
              </Text>
            </TouchableOpacity>
          )}

          <View className="h-px bg-gray-100" />

          {/* ── Food Title + Visibility (recipe mode) ── */}
          {isRecipeMode && (
            <>
              <View className="px-6 pt-5 pb-4 relative">
                <View className="flex-row items-center justify-between">
                  <TextInput
                    placeholder="Food title"
                    placeholderTextColor="#d1d5db"
                    value={postTitle}
                    onChangeText={setPostTitle}
                    style={{
                      flex: 1,
                      fontSize: 20,
                      color: "#111827",
                      paddingVertical: 4,
                      marginRight: 12,
                    }}
                  />
                  <TouchableOpacity
                    onPress={() => setShowVisibilityPicker((v) => !v)}
                    className="flex-row items-center bg-gray-100 px-3 py-1.5 rounded-full"
                    activeOpacity={0.7}
                  >
                    <Image
                      source={currentVisibility.icon}
                      style={{ width: 12, height: 12, tintColor: "#6B7280" }}
                      resizeMode="contain"
                    />
                    <Text className="text-sm text-gray-500 font-medium ml-1.5">
                      {currentVisibility.label}
                    </Text>
                    <Ionicons
                      name={showVisibilityPicker ? "chevron-up" : "chevron-down"}
                      size={10}
                      color="#9ca3af"
                      style={{ marginLeft: 4 }}
                    />
                  </TouchableOpacity>
                </View>

                {/* Visibility dropdown */}
                {showVisibilityPicker && (
                  <View
                    className="absolute right-6 bg-white z-20 rounded-2xl overflow-hidden"
                    style={{
                      top: 56,
                      width: 230,
                      shadowColor: "#000",
                      shadowOpacity: 0.1,
                      shadowRadius: 16,
                      shadowOffset: { width: 0, height: 4 },
                      elevation: 8,
                    }}
                  >
                    {VISIBILITY_OPTIONS.map((opt, idx) => (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          setPostVisibility(opt.value);
                          setShowVisibilityPicker(false);
                        }}
                        className={`flex-row items-center px-4 py-3.5 ${idx < VISIBILITY_OPTIONS.length - 1 ? "border-b border-gray-50" : ""}`}
                        activeOpacity={0.7}
                      >
                        <Image
                          source={opt.icon}
                          style={{
                            width: 16,
                            height: 16,
                            tintColor:
                              postVisibility === opt.value ? "#194132" : "#9ca3af",
                          }}
                          resizeMode="contain"
                        />
                        <View className="flex-1 ml-3">
                          <Text
                            className={`text-sm font-medium ${postVisibility === opt.value ? "text-primary-800" : "text-gray-700"}`}
                          >
                            {opt.label}
                          </Text>
                          <Text className="text-xs text-gray-400 mt-0.5">
                            {opt.desc}
                          </Text>
                        </View>
                        {postVisibility === opt.value && (
                          <Ionicons name="checkmark" size={16} color="#194132" />
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            </>
          )}

          {/* ── Caption ── */}
          <View className="px-6 pt-5 pb-4">
            {/* Visibility pill — simple post only */}
            {!isRecipeMode && (
              <View className="flex-row items-center justify-between mb-4 relative">
                <Text className="text-sm font-semibold text-gray-700">Caption</Text>
                <TouchableOpacity
                  onPress={() => setShowVisibilityPicker((v) => !v)}
                  className="flex-row items-center bg-gray-100 px-3 py-1.5 rounded-full"
                  activeOpacity={0.7}
                >
                  <Image
                    source={currentVisibility.icon}
                    style={{ width: 12, height: 12, tintColor: "#6B7280" }}
                    resizeMode="contain"
                  />
                  <Text className="text-sm text-gray-500 font-medium ml-1.5">
                    {currentVisibility.label}
                  </Text>
                  <Ionicons
                    name={showVisibilityPicker ? "chevron-up" : "chevron-down"}
                    size={10}
                    color="#9ca3af"
                    style={{ marginLeft: 4 }}
                  />
                </TouchableOpacity>

                {/* Visibility dropdown */}
                {showVisibilityPicker && (
                  <View
                    className="absolute right-0 top-9 bg-white z-20 rounded-2xl overflow-hidden"
                    style={{
                      width: 230,
                      shadowColor: "#000",
                      shadowOpacity: 0.1,
                      shadowRadius: 16,
                      shadowOffset: { width: 0, height: 4 },
                      elevation: 8,
                    }}
                  >
                    {VISIBILITY_OPTIONS.map((opt, idx) => (
                      <TouchableOpacity
                        key={opt.value}
                        onPress={() => {
                          setPostVisibility(opt.value);
                          setShowVisibilityPicker(false);
                        }}
                        className={`flex-row items-center px-4 py-3.5 ${idx < VISIBILITY_OPTIONS.length - 1 ? "border-b border-gray-50" : ""}`}
                        activeOpacity={0.7}
                      >
                        <Image
                          source={opt.icon}
                          style={{
                            width: 16,
                            height: 16,
                            tintColor:
                              postVisibility === opt.value ? "#194132" : "#9ca3af",
                          }}
                          resizeMode="contain"
                        />
                        <View className="flex-1 ml-3">
                          <Text
                            className={`text-sm font-medium ${postVisibility === opt.value ? "text-primary-800" : "text-gray-700"}`}
                          >
                            {opt.label}
                          </Text>
                          <Text className="text-xs text-gray-400 mt-0.5">
                            {opt.desc}
                          </Text>
                        </View>
                        {postVisibility === opt.value && (
                          <Ionicons name="checkmark" size={16} color="#194132" />
                        )}
                      </TouchableOpacity>
                    ))}
                  </View>
                )}
              </View>
            )}

            <TextInput
              placeholder={
                isRecipeMode
                  ? "What makes this dish special?"
                  : "Share a food memory, tip, or moment..."
              }
              placeholderTextColor="#d1d5db"
              value={postCaption}
              onChangeText={setPostCaption}
              multiline
              textAlignVertical="top"
              style={{
                fontSize: 15,
                color: "#111827",
                lineHeight: 24,
                minHeight: 96,
              }}
            />
          </View>

          {/* ── Recipe-only sections ── */}
          {isRecipeMode && (
            <>
              {/* Live ingredient tag preview */}
              {postIngredients.some((i) => i.name.trim()) && (
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={{ paddingHorizontal: 24, paddingBottom: 12 }}
                >
                  {postIngredients
                    .filter((i) => i.name.trim())
                    .map((i, index) => (
                      <View
                        key={index}
                        className="bg-primary-50 px-3 py-1 rounded-full mr-2"
                      >
                        <Text className="text-xs font-medium text-primary-700">
                          {i.name.trim()}
                        </Text>
                      </View>
                    ))}
                </ScrollView>
              )}

              {/* Ingredients */}
              <View className="px-6 pt-5 pb-2">
                <View className="flex-row items-center justify-between mb-4">
                  <Text className="text-base font-semibold text-gray-800">
                    Ingredients
                  </Text>
                  <TouchableOpacity
                    onPress={addIngredient}
                    activeOpacity={0.6}
                    className="flex-row items-center"
                  >
                    <Ionicons name="add" size={18} color="#194132" />
                    <Text className="text-sm text-primary-800 font-medium ml-0.5">
                      Add
                    </Text>
                  </TouchableOpacity>
                </View>

                {postIngredients.map((ingredient, index) => (
                  <View key={index} className="flex-row items-center py-2">
                    <View className="w-1.5 h-1.5 rounded-full bg-gray-300 mr-4 shrink-0" />
                    <TextInput
                      placeholder="Ingredient name"
                      placeholderTextColor="#d1d5db"
                      value={ingredient.name}
                      onChangeText={(val) =>
                        updateIngredient(index, "name", val)
                      }
                      style={{
                        flex: 1,
                        fontSize: 15,
                        color: "#111827",
                        paddingVertical: 6,
                      }}
                    />
                    <TextInput
                      placeholder="Amount"
                      placeholderTextColor="#d1d5db"
                      value={ingredient.amount}
                      onChangeText={(val) =>
                        updateIngredient(index, "amount", val)
                      }
                      style={{
                        width: 84,
                        fontSize: 14,
                        color: "#6B7280",
                        textAlign: "right",
                        paddingVertical: 6,
                        marginRight: 12,
                      }}
                    />
                    <TouchableOpacity
                      onPress={() => removeIngredient(index)}
                      disabled={postIngredients.length === 1}
                      activeOpacity={0.6}
                    >
                      <Ionicons
                        name="remove-circle-outline"
                        size={20}
                        color={
                          postIngredients.length === 1 ? "#e5e7eb" : "#d1d5db"
                        }
                      />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>

              {/* Instructions */}
              <View className="px-6 pt-6 pb-2">
                <View className="flex-row items-center justify-between mb-4">
                  <Text className="text-base font-semibold text-gray-800">
                    Steps
                  </Text>
                  <TouchableOpacity
                    onPress={addInstruction}
                    activeOpacity={0.6}
                    className="flex-row items-center"
                  >
                    <Ionicons name="add" size={18} color="#194132" />
                    <Text className="text-sm text-primary-800 font-medium ml-0.5">
                      Add step
                    </Text>
                  </TouchableOpacity>
                </View>

                {postInstructions.map((step, index) => (
                  <View key={index} className="flex-row items-start py-2">
                    <Text
                      style={{
                        fontSize: 13,
                        fontWeight: "700",
                        color: "#9ca3af",
                        minWidth: 22,
                        paddingTop: 8,
                        marginRight: 14,
                      }}
                    >
                      {index + 1}
                    </Text>
                    <TextInput
                      placeholder={
                        index === 0
                          ? "First, what do you do?"
                          : `Step ${index + 1}...`
                      }
                      placeholderTextColor="#d1d5db"
                      value={step}
                      onChangeText={(val) => updateInstruction(index, val)}
                      multiline
                      textAlignVertical="top"
                      style={{
                        flex: 1,
                        fontSize: 15,
                        color: "#111827",
                        lineHeight: 24,
                        paddingVertical: 6,
                        marginRight: 12,
                      }}
                    />
                    <TouchableOpacity
                      onPress={() => removeInstruction(index)}
                      disabled={postInstructions.length === 1}
                      activeOpacity={0.6}
                      style={{ paddingTop: 8 }}
                    >
                      <Ionicons
                        name="remove-circle-outline"
                        size={20}
                        color={
                          postInstructions.length === 1 ? "#e5e7eb" : "#d1d5db"
                        }
                      />
                    </TouchableOpacity>
                  </View>
                ))}
              </View>
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

export default CreatePostScreen;
