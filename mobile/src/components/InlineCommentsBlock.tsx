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
  Modal,
  ScrollView,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment, ReportReason } from "../api/feedApi";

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

const REPORT_REASONS: { key: ReportReason; label: string; sublabel?: string }[] = [
  { key: "harassment_bullying", label: "Harassment & Bullying" },
  { key: "inappropriate_language", label: "Inappropriate Language" },
  { key: "offensive_content", label: "Offensive Content", sublabel: "e.g., racism, slurs, hate" },
  { key: "false_information", label: "False Information", sublabel: "e.g., misleading advice" },
  { key: "trolling", label: "Trolling" },
  { key: "other", label: "Others" },
];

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
  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [loadingReplies, setLoadingReplies] = useState<Record<string, boolean>>({});
  const [replies, setReplies] = useState<Record<string, PostComment[]>>({});

  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const pulse = useRef(new Animated.Value(0)).current;

  const [commentOptions, setCommentOptions] = useState<PostComment | null>(null);
  const [showReportSheet, setShowReportSheet] = useState(false);
  const [reportTargetType, setReportTargetType] = useState<"comment" | "user">("comment");
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);

  const inputRef = useRef<TextInput>(null);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    if (!post) return;
    setLoading(true);
    feedApi
      .getComments(post.id)
      .then((rows) => setComments(rows || []))
      .catch(() => setComments([]))
      .finally(() => setLoading(false));
  }, [post]);

  useEffect(() => {
    if (!highlightCommentId) return;
    setHighlightedCommentId(highlightCommentId);
    pulse.setValue(0);
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 0, duration: 1000, useNativeDriver: true }),
    ]).start(() => setHighlightedCommentId(null));
  }, [highlightCommentId, pulse]);

  useEffect(() => {
    if (!post || !highlightedCommentId) return;
    const target = comments.find((comment) => comment.id === highlightedCommentId);
    if (target && target.repliesCount > 0 && !expandedReplies.has(target.id) && !loadingReplies[target.id]) {
      toggleReplies(target.id);
    }
  }, [post, highlightedCommentId, comments, expandedReplies, loadingReplies]);

  const isOwnComment = (comment: PostComment) => currentUser?.user_id === comment.user.id;

  const updateCommentLikeState = (commentId: string, isLiked: boolean, likesCount: number) => {
    const updater = (comment: PostComment) => ({ ...comment, isLiked, likesCount });
    setComments((prev) => prev.map((comment) => (comment.id === commentId ? updater(comment) : comment)));
    setReplies((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((parentId) => {
        next[parentId] = (next[parentId] || []).map((comment) =>
          comment.id === commentId ? updater(comment) : comment
        );
      });
      return next;
    });
  };

  const updateLoadedCommentById = (commentId: string, updater: (comment: PostComment) => PostComment) => {
    setComments((prev) => prev.map((comment) => (comment.id === commentId ? updater(comment) : comment)));
    setReplies((prev) => {
      const next = { ...prev };
      Object.keys(next).forEach((parentId) => {
        next[parentId] = (next[parentId] || []).map((comment) =>
          comment.id === commentId ? updater(comment) : comment
        );
      });
      return next;
    });
  };

  const loadReplies = async (commentId: string) => {
    if (!post) return;
    setLoadingReplies((prev) => ({ ...prev, [commentId]: true }));
    try {
      const data = await feedApi.getReplies(post.id, commentId);
      setReplies((prev) => ({ ...prev, [commentId]: data || [] }));
      setExpandedReplies((prev) => new Set(prev).add(commentId));
    } catch {
      Alert.alert("Error", "Could not load replies.");
    } finally {
      setLoadingReplies((prev) => ({ ...prev, [commentId]: false }));
    }
  };

  const toggleReplies = async (commentId: string) => {
    if (expandedReplies.has(commentId)) {
      setExpandedReplies((prev) => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
      return;
    }
    await loadReplies(commentId);
  };

  const handleToggleLike = async (comment: PostComment) => {
    if (!post) return;
    const wasLiked = comment.isLiked;
    const nextLiked = !wasLiked;
    const nextCount = wasLiked ? Math.max(0, comment.likesCount - 1) : comment.likesCount + 1;
    updateCommentLikeState(comment.id, nextLiked, nextCount);
    try {
      if (wasLiked) {
        await feedApi.unlikeComment(post.id, comment.id);
      } else {
        await feedApi.likeComment(post.id, comment.id);
      }
    } catch {
      updateCommentLikeState(comment.id, wasLiked, comment.likesCount);
    }
  };

  const submitComment = async () => {
    if (!post || !newComment.trim() || submitting) return;
    setSubmitting(true);
    try {
      if (replyTo) {
        const parentId = replyTo.id;
        const result = await feedApi.addReply(post.id, parentId, newComment.trim());
        const existingReplies = replies[parentId];
        if (existingReplies !== undefined) {
          setReplies((prev) => ({
            ...prev,
            [parentId]: [...existingReplies, result.reply],
          }));
        } else {
          const allReplies = await feedApi.getReplies(post.id, parentId);
          setReplies((prev) => ({ ...prev, [parentId]: allReplies }));
        }
        setExpandedReplies((prev) => new Set(prev).add(parentId));
        updateLoadedCommentById(parentId, (comment) => ({ ...comment, repliesCount: result.repliesCount }));
        setReplyTo(null);
      } else {
        const result = await feedApi.addComment(post.id, newComment.trim());
        setComments((prev) => [...prev, result.comment]);
        onCommentsCountChange?.(post.id, result.commentsCount);
      }
      setNewComment("");
      onSubmitDone?.();
    } catch (error: any) {
      Alert.alert("Error", error?.response?.data?.error || "Could not submit comment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportComment = async () => {
    if (!post || !commentOptions || !reportReason || submittingReport) return;
    if (reportReason === "other" && !otherReasonText.trim()) return;
    setSubmittingReport(true);
    try {
      if (reportTargetType === "user") {
        await feedApi.reportUser(
          commentOptions.user.id,
          reportReason as ReportReason,
          reportReason === "other" ? otherReasonText.trim() : undefined,
        );
      } else {
        await feedApi.reportComment(
          post.id,
          commentOptions.id,
          reportReason as ReportReason,
          reportReason === "other" ? otherReasonText.trim() : undefined,
        );
      }
      setShowReportSheet(false);
      setCommentOptions(null);
      setReportReason("");
      setOtherReasonText("");
      Alert.alert("Reported", "Thank you for your report.");
    } catch (err: any) {
      Alert.alert("Error", err?.response?.data?.error || "Could not submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  const renderActionSheet = () => (
    <Modal visible={!!commentOptions} transparent animationType="fade" onRequestClose={() => setCommentOptions(null)}>
      <TouchableOpacity
        activeOpacity={1}
        style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.35)", justifyContent: "flex-end" }}
        onPress={() => setCommentOptions(null)}
      >
        <View style={{ backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24 }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 14 }} />
          <Text style={{ paddingHorizontal: 20, fontSize: 12, color: "#9ca3af", marginBottom: 12, textTransform: "uppercase", letterSpacing: 1 }}>
            Comment options
          </Text>
          <TouchableOpacity
            style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
            onPress={() => {
              if (!commentOptions) return;
              setCommentOptions(null);
              setReportTargetType("comment");
              setTimeout(() => setShowReportSheet(true), 200);
            }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 12 }}>
              <Ionicons name="flag-outline" size={18} color="#ef4444" />
            </View>
            <View>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>Report Comment</Text>
              <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>Send this comment to moderation</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
            onPress={() => {
              if (!commentOptions) return;
              setCommentOptions(null);
              setReportTargetType("user");
              setTimeout(() => setShowReportSheet(true), 200);
            }}
          >
            <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#fff7ed", alignItems: "center", justifyContent: "center", marginRight: 12 }}>
              <Ionicons name="person-remove-outline" size={18} color="#f97316" />
            </View>
            <View>
              <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>Report User</Text>
              <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>Report the commenter</Text>
            </View>
          </TouchableOpacity>
          <TouchableOpacity
            style={{ marginHorizontal: 20, marginTop: 12, paddingVertical: 12, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center" }}
            onPress={() => setCommentOptions(null)}
          >
            <Text style={{ fontSize: 14, fontWeight: "700", color: "#4b5563" }}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );

  const renderReportSheet = () => (
    <Modal visible={showReportSheet} transparent animationType="slide" onRequestClose={() => setShowReportSheet(false)}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.35)" }}>
        <View style={{ backgroundColor: "white", borderTopLeftRadius: 22, borderTopRightRadius: 22, maxHeight: "82%" }}>
          <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 12 }} />
          <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingBottom: 8 }}>
            <TouchableOpacity onPress={() => setShowReportSheet(false)}>
              <Ionicons name="arrow-back" size={22} color="#374151" />
            </TouchableOpacity>
            <Text style={{ flex: 1, textAlign: "center", fontSize: 16, fontWeight: "700", color: "#111827" }}>
              Report {reportTargetType === "user" ? "User" : "Comment"}
            </Text>
            <View style={{ width: 22 }} />
          </View>
          <ScrollView showsVerticalScrollIndicator={false}>
            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.key}
                style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderTopWidth: 1, borderTopColor: "#f3f4f6" }}
                onPress={() => setReportReason(reason.key)}
              >
                <View style={{ flex: 1, marginRight: 12 }}>
                  <Text style={{ fontSize: 15, fontWeight: "600", color: "#111827" }}>{reason.label}</Text>
                  {reason.sublabel && <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>{reason.sublabel}</Text>}
                </View>
                <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: reportReason === reason.key ? "#194132" : "#d1d5db", alignItems: "center", justifyContent: "center" }}>
                  {reportReason === reason.key ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#194132" }} /> : null}
                </View>
              </TouchableOpacity>
            ))}
            {reportReason === "other" && (
              <View style={{ paddingHorizontal: 20, paddingTop: 12, paddingBottom: 8 }}>
                <TextInput
                  value={otherReasonText}
                  onChangeText={setOtherReasonText}
                  placeholder="Please describe the issue..."
                  placeholderTextColor="#9ca3af"
                  multiline
                  textAlignVertical="top"
                  style={{ minHeight: 96, borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 14, fontSize: 14, color: "#111827" }}
                />
              </View>
            )}
          </ScrollView>
          <View style={{ padding: 20 }}>
            <TouchableOpacity
              disabled={!reportReason || submittingReport || (reportReason === "other" && !otherReasonText.trim())}
              onPress={handleReportComment}
              style={{
                backgroundColor: !reportReason || submittingReport || (reportReason === "other" && !otherReasonText.trim()) ? "#e5e7eb" : "#194132",
                borderRadius: 14,
                paddingVertical: 14,
                alignItems: "center",
              }}
            >
              {submittingReport ? (
                <ActivityIndicator color="white" />
              ) : (
                <Text style={{ color: !reportReason || (reportReason === "other" && !otherReasonText.trim()) ? "#9ca3af" : "white", fontWeight: "700", fontSize: 14 }}>
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );

  const CommentRow = ({
    item,
    depth = 0,
    onReply,
  }: {
    item: PostComment;
    depth?: number;
    onReply?: () => void;
  }) => {
    const isHighlighted = highlightedCommentId === item.id;
    const isReply = depth > 0;
    const hasReplies = item.repliesCount > 0;
    const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.02] });
    const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });

    return (
      <Animated.View
        style={{
          marginBottom: isReply ? 10 : 14,
          marginLeft: depth > 0 ? 12 * depth : 0,
          paddingVertical: 4,
          paddingHorizontal: 0,
          backgroundColor: "transparent",
          transform: isHighlighted ? [{ scale }] : undefined,
          opacity: isHighlighted ? opacity : 1,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start" }}>
          <View style={{ alignItems: "center", flexShrink: 0 }}>
            <View style={{ width: isReply ? 30 : 34, height: isReply ? 30 : 34, borderRadius: 17, overflow: "hidden", backgroundColor: "#e5e7eb" }}>
            {item.user.avatar ? (
              <Image source={{ uri: item.user.avatar }} style={{ width: isReply ? 30 : 34, height: isReply ? 30 : 34 }} />
            ) : (
              <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
                <Ionicons name="person" size={isReply ? 14 : 16} color="#9ca3af" />
              </View>
            )}
            </View>
          </View>
          <View style={{ flex: 1, marginLeft: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ fontSize: isReply ? 12.5 : 13.5, fontWeight: "700", color: "#111827", flex: 1 }}>
                {item.user.name}
              </Text>
              <TouchableOpacity onPress={() => handleToggleLike(item)} style={{ flexDirection: "row", alignItems: "center", gap: 4, marginRight: 10 }}>
                <Ionicons name={item.isLiked ? "heart" : "heart-outline"} size={14} color={item.isLiked ? "#ef4444" : "#9ca3af"} />
                {item.likesCount > 0 && (
                  <Text style={{ fontSize: 11.5, fontWeight: "700", color: item.isLiked ? "#ef4444" : "#6b7280" }}>
                    {item.likesCount}
                  </Text>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => setCommentOptions(item)}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="ellipsis-horizontal" size={16} color="#9ca3af" />
              </TouchableOpacity>
            </View>
            <View style={{ backgroundColor: "#f3f4f6", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginTop: 6, alignSelf: "flex-start", maxWidth: "100%" }}>
              <Text style={{ fontSize: isReply ? 13.5 : 14, color: "#374151", lineHeight: isReply ? 18 : 20 }}>
                {item.content}
              </Text>
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, gap: 12 }}>
              <Text style={{ fontSize: 11.5, color: "#9ca3af" }}>{formatTimeAgo(item.createdAt)}</Text>
              <TouchableOpacity onPress={() => onReply?.()}>
                <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#194132" }}>Reply</Text>
              </TouchableOpacity>
              {hasReplies && (
                <TouchableOpacity onPress={() => toggleReplies(item.id)}>
                  <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#6b7280" }}>
                    {expandedReplies.has(item.id)
                      ? "Hide replies"
                      : `View ${item.repliesCount} ${item.repliesCount === 1 ? "reply" : "replies"}`}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        </View>

        {expandedReplies.has(item.id) && (
          <View style={{ marginTop: 10, paddingLeft: 22, position: "relative", zIndex: 1, elevation: 1 }}>
            <View style={{ position: "absolute", left: 12, top: 0, bottom: 0, width: 2, backgroundColor: "#e5e7eb", borderRadius: 1 }} />
            {(replies[item.id] || []).length > 3 ? (
              <ScrollView
                nestedScrollEnabled
                style={{ maxHeight: 240, backgroundColor: "transparent" }}
                contentContainerStyle={{ paddingRight: 2, paddingBottom: 2 }}
                showsVerticalScrollIndicator={false}
              >
                {(replies[item.id] || []).map((reply) => (
                  <CommentRow key={reply.id} item={reply} depth={depth + 1} onReply={() => setReplyTo(reply)} />
                ))}
              </ScrollView>
            ) : (
              <View>
                {(replies[item.id] || []).map((reply) => (
                  <CommentRow key={reply.id} item={reply} depth={depth + 1} onReply={() => setReplyTo(reply)} />
                ))}
              </View>
            )}
          </View>
        )}

        {loadingReplies[item.id] && (
          <View style={{ marginTop: 8, flexDirection: "row", alignItems: "center" }}>
            <ActivityIndicator size="small" color="#194132" />
            <Text style={{ marginLeft: 8, fontSize: 12, color: "#9ca3af" }}>Loading replies...</Text>
          </View>
        )}
      </Animated.View>
    );
  };

  if (!post) return null;

  return (
    <View style={{ paddingTop: 20, paddingBottom: 8 + insets.bottom }}>
      <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827", marginBottom: 14, paddingHorizontal: 20 }}>
        Comments{post.commentsCount ? ` (${post.commentsCount})` : ""}
      </Text>

      <View style={{ paddingHorizontal: 20 }}>
        {loading ? (
          <ActivityIndicator size="small" color="#194132" />
        ) : comments.length === 0 ? (
          <Text style={{ fontSize: 14, color: "#9ca3af", paddingVertical: 12 }}>No comments yet. Be the first!</Text>
        ) : (
          comments.map((comment) => (
            <CommentRow
              key={comment.id}
              item={comment}
              depth={0}
              onReply={() => setReplyTo(comment)}
            />
          ))
        )}
      </View>

      {replyTo && (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8, marginBottom: 10, marginHorizontal: 20, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: "#f3f4f6" }}>
          <Text style={{ flex: 1, fontSize: 12.5, color: "#4b5563" }}>
            Replying to <Text style={{ fontWeight: "700" }}>@{replyTo.user.name}</Text>
          </Text>
          <TouchableOpacity onPress={() => setReplyTo(null)}>
            <Ionicons name="close" size={16} color="#6b7280" />
          </TouchableOpacity>
        </View>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, paddingHorizontal: 20, paddingBottom: 12 }}>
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
            ref={inputRef}
            value={newComment}
            onChangeText={setNewComment}
            placeholder={replyTo ? `Reply as ${currentUser?.display_name || currentUser?.username || "you"}` : `Comment as ${currentUser?.display_name || currentUser?.username || "you"}`}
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

      {renderActionSheet()}
      {renderReportSheet()}
    </View>
  );
}
