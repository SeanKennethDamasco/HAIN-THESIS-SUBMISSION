import React, { useEffect, useRef, useState } from "react";
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  Animated,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment } from "../api/feedApi";

type Props = {
  post: FeedPost | null;
  currentUser: any;
  highlightCommentId?: string | null;
  onCommentsCountChange?: (postId: string, count: number) => void;
  onSubmitDone?: () => void;
};

const formatTimeAgo = (dateStr: string): string => {
  const now = new Date();
  const date = new Date(dateStr);
  const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);
  if (seconds < 60) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return date.toLocaleDateString();
};

export default function InlineCommentsBlock({
  post,
  currentUser,
  highlightCommentId,
  onCommentsCountChange,
  onSubmitDone,
}: Props) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loading, setLoading] = useState(false);
  const [newComment, setNewComment] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const pulse = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!post) return;
    setLoading(true);
    feedApi.getComments(post.id)
      .then((rows) => setComments(rows || []))
      .catch(() => setComments([]))
      .finally(() => setLoading(false));
  }, [post]);

  useEffect(() => {
    if (!highlightCommentId) return;
    setHighlightedCommentId(highlightCommentId);
    pulse.setValue(0);
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 180, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 900, useNativeDriver: true }),
    ]).start(() => setHighlightedCommentId(null));
  }, [highlightCommentId, pulse]);

  const submitComment = async () => {
    if (!post || !newComment.trim() || submitting) return;
    setSubmitting(true);
    try {
      const result = await feedApi.addComment(post.id, newComment.trim());
      setComments((prev) => [...prev, result.comment]);
      onCommentsCountChange?.(post.id, result.commentsCount);
      setNewComment("");
      onSubmitDone?.();
    } catch (error: any) {
      Alert.alert("Error", error?.response?.data?.error || "Could not submit comment.");
    } finally {
      setSubmitting(false);
    }
  };

  const isOwn = (comment: PostComment) => currentUser?.user_id === comment.user.id;

  if (!post) return null;

  return (
    <View style={{ paddingHorizontal: 20, paddingTop: 20, paddingBottom: 28 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827", marginBottom: 14 }}>
        Comments{post.commentsCount ? ` (${post.commentsCount})` : ""}
      </Text>

      {loading ? (
        <ActivityIndicator size="small" color="#194132" />
      ) : comments.length === 0 ? (
        <Text style={{ fontSize: 14, color: "#9ca3af", paddingVertical: 12 }}>No comments yet. Be the first!</Text>
      ) : (
        comments.map((comment) => {
          const isHighlighted = highlightedCommentId === comment.id;
          const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.015] });
          const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.93, 1] });

          return (
            <Animated.View
              key={comment.id}
              style={[
                {
                  flexDirection: "row",
                  alignItems: "flex-start",
                  marginBottom: 16,
                  padding: 12,
                  borderRadius: 18,
                  backgroundColor: isHighlighted ? "#fef3c7" : "#f9fafb",
                },
                isHighlighted && { transform: [{ scale }], opacity },
              ]}
            >
              <View style={{ width: 34, height: 34, borderRadius: 17, overflow: "hidden", marginRight: 10, backgroundColor: "#e5e7eb" }}>
                {comment.user.avatar ? (
                  <Image source={{ uri: comment.user.avatar }} style={{ width: 34, height: 34 }} />
                ) : (
                  <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                    <Ionicons name="person" size={16} color="#9ca3af" />
                  </View>
                )}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 13, fontWeight: "700", color: "#111827" }}>
                  {comment.user.name}{isOwn(comment) ? " · you" : ""}
                </Text>
                <Text style={{ fontSize: 14, color: "#374151", lineHeight: 20, marginTop: 3 }}>
                  {comment.content}
                </Text>
                <Text style={{ fontSize: 11, color: "#9ca3af", marginTop: 4 }}>
                  {formatTimeAgo(comment.createdAt)}
                </Text>
              </View>
            </Animated.View>
          );
        })
      )}

      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, overflow: "hidden", marginRight: 10, backgroundColor: "#f3f4f6" }}>
          {currentUser?.profile_image_url ? (
            <Image source={{ uri: currentUser.profile_image_url }} style={{ width: 38, height: 38 }} />
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="person" size={18} color="#9ca3af" />
            </View>
          )}
        </View>
        <View style={{ flex: 1, flexDirection: "row", alignItems: "center", backgroundColor: "#f3f4f6", borderRadius: 22, paddingHorizontal: 14 }}>
          <TextInput
            value={newComment}
            onChangeText={setNewComment}
            placeholder={`Comment as ${currentUser?.display_name || currentUser?.username || "you"}`}
            placeholderTextColor="#9ca3af"
            multiline
            style={{ flex: 1, minHeight: 42, maxHeight: 120, fontSize: 14, color: "#111827", paddingVertical: 10 }}
          />
          {newComment.trim().length > 0 && (
            <TouchableOpacity onPress={submitComment} disabled={submitting} style={{ marginLeft: 8 }}>
              {submitting ? (
                <ActivityIndicator size="small" color="#194132" />
              ) : (
                <Text style={{ fontSize: 14, fontWeight: "700", color: "#194132" }}>Post</Text>
              )}
            </TouchableOpacity>
          )}
        </View>
      </View>
    </View>
  );
}
