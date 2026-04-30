import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  View,
  Text,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Image,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TextInput,
  ActivityIndicator,
  Alert,
  StyleSheet,
  Keyboard,
  Animated,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment, ReportReason } from "../api/feedApi";
import UserBadge from "./UserBadge";

const REPORT_REASONS: { key: ReportReason; label: string; sublabel?: string }[] = [
  { key: "harassment_bullying", label: "Harassment & Bullying" },
  { key: "inappropriate_language", label: "Inappropriate Language" },
  { key: "offensive_content", label: "Offensive Content", sublabel: "e.g., Racism, Religious disrespect" },
  { key: "false_information", label: "False Information", sublabel: "e.g., Fake ingredients, dangerous cooking advice" },
  { key: "trolling", label: "Trolling", sublabel: "e.g., Chronic arguing" },
  { key: "other", label: "Others" },
];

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
  const weeks = Math.floor(days / 7);
  if (weeks < 4) return `${weeks}w`;
  return date.toLocaleDateString();
};

interface CommentModalProps {
  visible: boolean;
  onClose: () => void;
  post: FeedPost | null;
  currentUser: any;
  onCommentsCountChange?: (postId: string, count: number) => void;
  highlightCommentId?: string | null;
}

export default function CommentModal({
  visible,
  onClose,
  post,
  currentUser,
  onCommentsCountChange,
  highlightCommentId,
}: CommentModalProps) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState("");
  const [localCommentsCount, setLocalCommentsCount] = useState(post?.commentsCount ?? 0);
  const [submittingComment, setSubmittingComment] = useState(false);

  const [replyTo, setReplyTo] = useState<PostComment | null>(null);
  const [expandedReplies, setExpandedReplies] = useState<Set<string>>(new Set());
  const [loadingReplies, setLoadingReplies] = useState<{ [id: string]: boolean }>({});
  const [replies, setReplies] = useState<{ [id: string]: PostComment[] }>({});

  const [editingComment, setEditingComment] = useState<PostComment | null>(null);
  const [editContent, setEditContent] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [commentOptions, setCommentOptions] = useState<PostComment | null>(null);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportTargetType, setReportTargetType] = useState<"comment" | "user">("comment");
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [otherReasonText, setOtherReasonText] = useState("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);

  const inputRef = useRef<TextInput>(null);
  const listRef = useRef<FlatList<PostComment> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightAnim = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();

  const updateLoadedCommentById = useCallback((commentId: string, updater: (comment: PostComment) => PostComment) => {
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
  }, []);

  const flatListExtraData = useMemo(
    () => ({ comments, replies, editingComment, expandedReplies }),
    [comments, replies, editingComment, expandedReplies]
  );

  // Fetch comments when modal opens
  useEffect(() => {
    if (visible && post) {
      setLocalCommentsCount(post.commentsCount);
      setLoadingComments(true);
      feedApi.getComments(post.id)
        .then((data) => setComments(data || []))
        .catch(() => setComments([]))
        .finally(() => setLoadingComments(false));
    } else if (!visible) {
      // Reset when closed
      setComments([]);
      setReplyTo(null);
      setEditingComment(null);
      setExpandedReplies(new Set());
      setReplies({});
      setNewComment("");
      setHighlightedCommentId(null);
    }
  }, [visible, post]);

  useEffect(() => {
    if (!visible || !highlightCommentId) return;
    setHighlightedCommentId(highlightCommentId);
  }, [visible, highlightCommentId]);

  useEffect(() => {
    if (!highlightedCommentId) return;

    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current);
    }

    highlightAnim.setValue(0);
    Animated.sequence([
      Animated.timing(highlightAnim, {
        toValue: 1,
        duration: 180,
        useNativeDriver: true,
      }),
      Animated.timing(highlightAnim, {
        toValue: 0,
        duration: 1000,
        useNativeDriver: true,
      }),
    ]).start();

    highlightTimerRef.current = setTimeout(() => {
      setHighlightedCommentId(null);
    }, 1300);

    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
    };
  }, [highlightedCommentId, highlightAnim]);

  useEffect(() => {
    if (!visible || loadingComments || !highlightedCommentId || comments.length === 0) return;
    const index = comments.findIndex((comment) => comment.id === highlightedCommentId);
    if (index < 0) return;

    const timer = setTimeout(() => {
      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.25 });
    }, 100);

    return () => clearTimeout(timer);
  }, [visible, loadingComments, highlightedCommentId, comments]);

  const loadReplies = useCallback(async (commentId: string) => {
    if (!post) return;
    setLoadingReplies((prev) => ({ ...prev, [commentId]: true }));
    try {
      const data = await feedApi.getReplies(post.id, commentId);
      setReplies((prev) => ({ ...prev, [commentId]: data || [] }));
      setExpandedReplies((prev) => new Set([...prev, commentId]));
    } catch {
      Alert.alert("Error", "Could not load replies.");
    } finally {
      setLoadingReplies((prev) => ({ ...prev, [commentId]: false }));
    }
  }, [post]);

  const toggleReplies = useCallback((commentId: string) => {
    if (expandedReplies.has(commentId)) {
      setExpandedReplies((prev) => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
    } else {
      loadReplies(commentId);
    }
  }, [expandedReplies, loadReplies]);

  const submitComment = async () => {
    if (!newComment.trim() || !post || submittingComment) return;
    Keyboard.dismiss();
    setSubmittingComment(true);
    try {
      if (replyTo) {
        const parentId = replyTo.id;
        const result = await feedApi.addReply(post.id, parentId, newComment.trim());
        // If existing replies were already loaded, append; otherwise fetch all so we don't show a partial list
        const existingReplies = replies[parentId];
        if (existingReplies !== undefined) {
          setReplies((prev) => ({
            ...prev,
            [parentId]: [...existingReplies, result.reply],
          }));
        } else {
          // Replies weren't loaded yet — fetch them all (new reply is already in DB)
          const allReplies = await feedApi.getReplies(post.id, parentId);
          setReplies((prev) => ({ ...prev, [parentId]: allReplies }));
        }
        // Ensure replies are expanded
        setExpandedReplies((prev) => new Set([...prev, parentId]));
        // Update repliesCount on the direct parent comment wherever it is loaded
        updateLoadedCommentById(parentId, (comment) => ({ ...comment, repliesCount: result.repliesCount }));
        setReplyTo(null);
      } else {
        const result = await feedApi.addComment(post.id, newComment.trim());
        setComments((prev) => [...prev, result.comment]);
        setLocalCommentsCount(result.commentsCount);
        onCommentsCountChange?.(post.id, result.commentsCount);
      }
      setNewComment("");
    } catch (err: any) {
      const isNetworkError = !err?.response;
      const msg = isNetworkError
        ? "The server is starting up. Please wait a moment and try again."
        : (err?.response?.data?.error || "Could not submit comment. Please try again.");
      Alert.alert(
        isNetworkError ? "Server Starting Up" : "Error",
        msg,
        isNetworkError
          ? [
              { text: "Cancel", style: "cancel" },
              { text: "Retry", onPress: submitComment },
            ]
          : [{ text: "OK" }]
      );
    } finally {
      setSubmittingComment(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editingComment || !post || !editContent.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const result = await feedApi.editComment(post.id, editingComment.id, editContent.trim());
      const updateInList = (list: PostComment[]) =>
        list.map((c) =>
          c.id === editingComment.id
            ? { ...c, content: result.content, isEdited: result.isEdited, editedAt: result.editedAt }
            : c
        );
      if (editingComment.parentCommentId) {
        setReplies((prev) => ({
          ...prev,
          [editingComment.parentCommentId!]: updateInList(prev[editingComment.parentCommentId!] || []),
        }));
      } else {
        setComments(updateInList);
      }
      setEditingComment(null);
    } catch {
      Alert.alert("Error", "Could not save edit.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteComment = async (comment: PostComment) => {
    if (!post) return;
    Alert.alert(
      "Delete Comment",
      "Are you sure you want to delete this comment?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            try {
              const result = await feedApi.deleteComment(post.id, comment.id);
              if (comment.parentCommentId) {
                // Remove from replies list
                setReplies((prev) => ({
                  ...prev,
                  [comment.parentCommentId!]: (prev[comment.parentCommentId!] || []).filter((r) => r.id !== comment.id),
                }));
                // Update repliesCount on parent
                updateLoadedCommentById(comment.parentCommentId, (parent) => ({
                  ...parent,
                  repliesCount: result.repliesCount,
                }));
              } else {
                setComments((prev) => prev.filter((c) => c.id !== comment.id));
                setLocalCommentsCount(result.commentsCount);
                onCommentsCountChange?.(post.id, result.commentsCount);
              }
            } catch {
              Alert.alert("Error", "Could not delete comment.");
            }
          },
        },
      ]
    );
  };

  const handleToggleLike = async (comment: PostComment, isReply: boolean) => {
    if (!post) return;
    const wasLiked = comment.isLiked;
    const updateFn = (list: PostComment[]) =>
      list.map((c) =>
        c.id === comment.id
          ? { ...c, isLiked: !wasLiked, likesCount: wasLiked ? c.likesCount - 1 : c.likesCount + 1 }
          : c
      );
    if (isReply && comment.parentCommentId) {
      setReplies((prev) => ({
        ...prev,
        [comment.parentCommentId!]: updateFn(prev[comment.parentCommentId!] || []),
      }));
    } else {
      setComments(updateFn);
    }
    try {
      if (wasLiked) {
        await feedApi.unlikeComment(post.id, comment.id);
      } else {
        await feedApi.likeComment(post.id, comment.id);
      }
    } catch {
      // Revert
      const revertFn = (list: PostComment[]) =>
        list.map((c) =>
          c.id === comment.id
            ? { ...c, isLiked: wasLiked, likesCount: comment.likesCount }
            : c
        );
      if (isReply && comment.parentCommentId) {
        setReplies((prev) => ({
          ...prev,
          [comment.parentCommentId!]: revertFn(prev[comment.parentCommentId!] || []),
        }));
      } else {
        setComments(revertFn);
      }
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
      setShowReportModal(false);
      setReportReason("");
      setOtherReasonText("");
      setCommentOptions(null);
      Alert.alert("Reported", "Thank you for your report.");
    } catch (err: any) {
      const msg = err?.response?.data?.error || "Could not submit report.";
      Alert.alert("Error", msg);
    } finally {
      setSubmittingReport(false);
    }
  };


  const isOwnComment = (comment: PostComment) =>
    currentUser?.user_id === comment.user.id;

  // Render a single comment or reply row
  const renderCommentRow = (item: PostComment, depth = 0) => {
    const isReply = depth > 0;
    const isEditing = editingComment?.id === item.id;
    const hasExpandedReplies = expandedReplies.has(item.id) && (replies[item.id]?.length ?? 0) > 0;
    const isHighlighted = highlightedCommentId === item.id;
    const highlightScale = highlightAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 1.02],
    });
    const highlightOpacity = highlightAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.94, 1],
    });

    const rowContent = (
      <Animated.View
        style={[
          styles.commentRow,
          isReply && styles.replyRow,
          depth > 0 && { marginLeft: 14 * depth },
          isHighlighted && styles.highlightRow,
          isHighlighted && { transform: [{ scale: highlightScale }], opacity: highlightOpacity },
        ]}
      >
        {/* Avatar column */}
        <View style={styles.avatarColumn}>
          <View style={[styles.avatar, isReply && styles.replyAvatar]}>
            {item.user.avatar ? (
              <Image source={{ uri: item.user.avatar }} style={[styles.avatarImage, isReply && styles.replyAvatarImage]} />
            ) : (
              <Ionicons name="person" size={isReply ? 18 : 22} color="#9ca3af" />
            )}
          </View>
        </View>

        {/* Content area */}
        <View style={styles.commentContent}>
          {/* Name row: name + verified | heart + count + dots */}
          <View style={styles.nameRow}>
            <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
              <Text style={styles.nameText}>{item.user.name}</Text>
              <UserBadge subscriptionTier={item.user.subscription_tier} />
              {item.isEdited && (
                <Text style={styles.editedLabel}> · edited</Text>
              )}
            </View>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              <TouchableOpacity
                style={styles.footerAction}
                onPress={() => handleToggleLike(item, isReply)}
                activeOpacity={0.6}
              >
                <Ionicons
                  name={item.isLiked ? "heart" : "heart-outline"}
                  size={16}
                  color={item.isLiked ? "#ef4444" : "#9ca3af"}
                />
                {item.likesCount > 0 && (
                  <Text style={[styles.footerActionText, item.isLiked && { color: "#ef4444" }]}>
                    {item.likesCount}
                  </Text>
                )}
              </TouchableOpacity>
              {!isEditing && (
                <TouchableOpacity
                  onPress={() => setCommentOptions(item)}
                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                >
                  <Ionicons name="ellipsis-horizontal" size={16} color="#9ca3af" />
                </TouchableOpacity>
              )}
            </View>
          </View>

          {/* Comment bubble or edit input */}
          {isEditing ? (
            <View style={styles.editContainer}>
              <TextInput
                value={editContent}
                onChangeText={setEditContent}
                multiline
                autoFocus
                style={styles.editInput}
              />
              <View style={styles.editButtons}>
                <TouchableOpacity
                  onPress={() => setEditingComment(null)}
                  style={styles.editCancelBtn}
                >
                  <Text style={styles.editCancelText}>Cancel</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={handleSaveEdit}
                  disabled={savingEdit || !editContent.trim()}
                  style={styles.editSaveBtn}
                >
                  {savingEdit ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Text style={styles.editSaveText}>Save</Text>
                  )}
                </TouchableOpacity>
              </View>
            </View>
          ) : (
            <View style={styles.commentBubble}>
              <Text style={styles.commentText}>{item.content}</Text>
            </View>
          )}

          {/* Footer: date + Reply */}
          {!isEditing && (
            <View style={styles.commentFooter}>
              <Text style={styles.timeText}>{formatTimeAgo(item.createdAt)}</Text>
              <TouchableOpacity
                onPress={() => {
                  setReplyTo(item);
                  setTimeout(() => inputRef.current?.focus(), 100);
                }}
                activeOpacity={0.6}
              >
                <Text style={styles.replyBtnText}>Reply</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* "View X replies" toggle (only top-level) */}
          {item.repliesCount > 0 && !isEditing && (
            <TouchableOpacity
              style={styles.viewRepliesBtn}
              onPress={() => toggleReplies(item.id)}
              activeOpacity={0.6}
            >
              {loadingReplies[item.id] ? (
                <ActivityIndicator size="small" color="#194132" style={{ marginRight: 6 }} />
              ) : (
                <View
                  style={{
                    width: 20,
                    height: 1,
                    backgroundColor: "#9ca3af",
                    marginRight: 8,
                  }}
                />
              )}
              <Text style={styles.viewRepliesText}>
                {expandedReplies.has(item.id)
                  ? "Hide replies"
                  : `View ${item.repliesCount} ${item.repliesCount === 1 ? "reply" : "replies"}`}
              </Text>
            </TouchableOpacity>
          )}

          {/* Expanded replies */}
          {expandedReplies.has(item.id) && (
            <View style={{ position: "relative", zIndex: 1, elevation: 1, marginTop: 10, paddingLeft: 22 }}>
              <View style={{ position: "absolute", left: 12, top: 0, bottom: 0, width: 2, backgroundColor: "#e5e7eb", borderRadius: 1 }} />
              {(replies[item.id] || []).length > 3 ? (
                <ScrollView
                  nestedScrollEnabled
                  style={{ maxHeight: 240, backgroundColor: "transparent" }}
                  contentContainerStyle={{ paddingRight: 2, paddingBottom: 2 }}
                  showsVerticalScrollIndicator={false}
                >
                  {(replies[item.id] || []).map((reply) => (
                    <View key={reply.id}>
                      {renderCommentRow(reply, depth + 1)}
                    </View>
                  ))}
                </ScrollView>
              ) : (
                <View>
                  {(replies[item.id] || []).map((reply) => (
                    <View key={reply.id}>
                      {renderCommentRow(reply, depth + 1)}
                    </View>
                  ))}
                </View>
              )}
            </View>
          )}
        </View>
      </Animated.View>
    );

    if (!isReply) {
      return (
        <View key={item.id} style={styles.commentCard}>
          {rowContent}
        </View>
      );
    }

    return rowContent;
  };

  const renderComment = ({ item }: { item: PostComment }) => renderCommentRow(item, 0);

  return (
    <>
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={onClose}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === "ios" ? "padding" : "height"}
          style={{ flex: 1 }}
        >
          <View style={{ flex: 1, justifyContent: "flex-end" }}>
            {/* Backdrop */}
            <TouchableOpacity
              style={StyleSheet.absoluteFillObject}
              activeOpacity={1}
              onPress={onClose}
            />

            <View style={styles.sheet}>
              {/* Handle */}
              <View style={styles.handle} />

              {/* Header */}
              <View style={styles.header}>
                <TouchableOpacity onPress={onClose} style={styles.backBtn}>
                  <Ionicons name="arrow-back" size={22} color="#374151" />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                  <Text style={styles.headerTitle}>Comments</Text>
                  {post && (
                    <Text style={styles.headerSubtitle} numberOfLines={1}>
                      {post.title ? `${post.title} · ` : ""}{post.user.name}
                    </Text>
                  )}
                </View>
                {post && (
                  <Text style={styles.countText}>{localCommentsCount}</Text>
                )}
              </View>

              {/* Comment list */}
              {loadingComments ? (
                <View style={styles.centeredLoader}>
                  <ActivityIndicator size="large" color="#194132" />
                </View>
              ) : (
                <FlatList
                  ref={listRef}
                  data={comments}
                  extraData={flatListExtraData}
                  renderItem={renderComment}
                  keyExtractor={(item) => item.id}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingTop: 4, paddingBottom: 48 + insets.bottom }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
                  onScrollToIndexFailed={({ index, averageItemLength }) => {
                    const delay = Math.max(50, Math.min(300, Math.floor(averageItemLength || 80)));
                    setTimeout(() => {
                      listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.25 });
                    }, delay);
                  }}
                  ListEmptyComponent={
                    <View style={styles.emptyState}>
                      <Ionicons name="chatbubble-outline" size={52} color="#e5e7eb" />
                      <Text style={styles.emptyTitle}>No comments yet</Text>
                      <Text style={styles.emptySubtitle}>Be the first to comment</Text>
                    </View>
                  }
                />
              )}

              {/* Reply-to chip */}
              {replyTo && (
                <View style={styles.replyChip}>
                  <Text style={styles.replyChipText}>
                    Replying to{" "}
                    <Text style={{ fontWeight: "700" }}>@{replyTo.user.name}</Text>
                  </Text>
                  <TouchableOpacity onPress={() => { setReplyTo(null); setNewComment(""); }}>
                    <Ionicons name="close" size={16} color="#6b7280" />
                  </TouchableOpacity>
                </View>
              )}

              {/* Input bar */}
              <View
                style={[
                  styles.inputBar,
                  { paddingBottom: (Platform.OS === "ios" ? 24 : 12) + insets.bottom },
                ]}
              >
                <View style={styles.inputAvatar}>
                  {currentUser?.profile_image_url ? (
                    <Image
                      source={{ uri: currentUser.profile_image_url }}
                      style={{ width: 40, height: 40 }}
                    />
                  ) : (
                    <Ionicons name="person" size={20} color="#9ca3af" />
                  )}
                </View>
                <TextInput
                  ref={inputRef}
                  style={styles.textInput}
                  placeholder={
                    replyTo
                      ? `Reply to @${replyTo.user.name}...`
                      : "Write a comment..."
                  }
                  placeholderTextColor="#9ca3af"
                  value={newComment}
                  onChangeText={setNewComment}
                  multiline
                />
                <TouchableOpacity
                  onPress={submitComment}
                  disabled={!newComment.trim() || submittingComment}
                  style={[
                    styles.sendBtn,
                    { backgroundColor: newComment.trim() ? "#194132" : "#e5e7eb" },
                  ]}
                >
                  {submittingComment ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons
                      name="send"
                      size={15}
                      color={newComment.trim() ? "white" : "#9ca3af"}
                    />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* Comment Options Bottom Sheet */}
      <Modal
        visible={!!commentOptions}
        animationType="slide"
        transparent
        onRequestClose={() => setCommentOptions(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.4)" }}
          activeOpacity={1}
          onPress={() => setCommentOptions(null)}
        >
          <View style={styles.optionsSheet}>
            <View style={styles.optionsHandle} />
            {commentOptions && isOwnComment(commentOptions) ? (
              <>
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={() => {
                    const c = commentOptions;
                    setCommentOptions(null);
                    setEditingComment(c);
                    setEditContent(c.content);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#e8f5f0" }]}>
                    <Ionicons name="create-outline" size={20} color="#194132" />
                  </View>
                  <View>
                    <Text style={styles.optionLabel}>Edit Comment</Text>
                    <Text style={styles.optionDesc}>Change your comment text</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={() => {
                    const c = commentOptions;
                    setCommentOptions(null);
                    handleDeleteComment(c);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#fef2f2" }]}>
                    <Ionicons name="trash-outline" size={20} color="#ef4444" />
                  </View>
                  <View>
                    <Text style={[styles.optionLabel, { color: "#ef4444" }]}>Delete Comment</Text>
                    <Text style={styles.optionDesc}>This cannot be undone</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              <>
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={() => {
                    setReportTargetType("comment");
                    setReportReason("");
                    setOtherReasonText("");
                    setShowReportModal(true);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#fef2f2" }]}>
                    <Ionicons name="flag-outline" size={20} color="#ef4444" />
                  </View>
                  <View>
                    <Text style={styles.optionLabel}>Report Comment</Text>
                    <Text style={styles.optionDesc}>Flag this comment for review</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={() => {
                    setReportTargetType("user");
                    setReportReason("");
                    setOtherReasonText("");
                    setShowReportModal(true);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#fff7ed" }]}>
                    <Ionicons name="person-remove-outline" size={20} color="#f97316" />
                  </View>
                  <View>
                    <Text style={styles.optionLabel}>Report User</Text>
                    <Text style={styles.optionDesc}>
                      Report {commentOptions?.user.name} to our team
                    </Text>
                  </View>
                </TouchableOpacity>
              </>
            )}
            <TouchableOpacity
              style={styles.cancelBtn}
              onPress={() => setCommentOptions(null)}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* Report Reason Modal */}
      <Modal
        visible={showReportModal}
        animationType="slide"
        transparent
        onRequestClose={() => setShowReportModal(false)}
      >
        <View style={styles.reportModalOverlay}>
          <View style={styles.reportSheet}>
            <View style={styles.optionsHandle} />
            {/* Header */}
            <View style={styles.reportHeader}>
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="arrow-back" size={24} color="#374151" />
              </TouchableOpacity>
              <Text style={styles.reportTitle}>{reportTargetType === "user" ? "Report User" : "Report Comment"}</Text>
              <View style={{ width: 24 }} />
            </View>
            <Text style={styles.reportSubtitle}>Why are you reporting this {reportTargetType}?</Text>
            {/* Scrollable reasons */}
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {REPORT_REASONS.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  style={styles.reasonRow}
                  onPress={() => setReportReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text style={styles.reasonLabel}>{reason.label}</Text>
                    {reason.sublabel && (
                      <Text style={styles.reasonSublabel}>{reason.sublabel}</Text>
                    )}
                  </View>
                  <View
                    style={[
                      styles.radioCircle,
                      reportReason === reason.key && styles.radioSelected,
                    ]}
                  >
                    {reportReason === reason.key && (
                      <Ionicons name="checkmark" size={14} color="white" />
                    )}
                  </View>
                </TouchableOpacity>
              ))}
              {reportReason === "other" && (
                <View style={{ paddingHorizontal: 24, paddingTop: 16, paddingBottom: 8 }}>
                  <TextInput
                    value={otherReasonText}
                    onChangeText={setOtherReasonText}
                    placeholder="Please describe the violation..."
                    placeholderTextColor="#d1d5db"
                    multiline
                    textAlignVertical="top"
                    maxLength={300}
                    style={{
                      borderWidth: 1,
                      borderColor: "#e5e7eb",
                      borderRadius: 14,
                      padding: 14,
                      fontSize: 15,
                      color: "#111827",
                      minHeight: 100,
                      lineHeight: 22,
                    }}
                  />
                  <Text style={{ fontSize: 12, color: "#9ca3af", textAlign: "right", marginTop: 6 }}>
                    {otherReasonText.length}/300
                  </Text>
                </View>
              )}
              <View style={{ height: 16 }} />
            </ScrollView>
            {/* Submit button */}
            <View style={styles.submitReportWrapper}>
              <TouchableOpacity
                style={[
                  styles.submitReportBtn,
                  (!reportReason || (reportReason === "other" && !otherReasonText.trim())) && styles.submitReportBtnDisabled,
                ]}
                onPress={handleReportComment}
                disabled={!reportReason || submittingReport || (reportReason === "other" && !otherReasonText.trim())}
              >
                {submittingReport ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text
                    style={[
                      styles.submitReportText,
                      (!reportReason || (reportReason === "other" && !otherReasonText.trim())) && { color: "#9ca3af" },
                    ]}
                  >
                    Submit Report
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

    </>
  );
}

const styles = StyleSheet.create({
  sheet: {
    backgroundColor: "white",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    height: "100%",
    overflow: "hidden",
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#e5e7eb",
    alignSelf: "center",
    marginTop: 10,
    marginBottom: 4,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  backBtn: {
    padding: 4,
    marginLeft: -4,
    marginRight: 12,
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },
  headerSubtitle: {
    fontSize: 12,
    color: "#9ca3af",
    marginTop: 1,
  },
  countText: {
    fontSize: 14,
    color: "#9ca3af",
  },
  centeredLoader: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingTop: 80,
  },
  emptyTitle: {
    color: "#9ca3af",
    marginTop: 12,
    fontWeight: "500",
    fontSize: 16,
  },
  emptySubtitle: {
    color: "#d1d5db",
    fontSize: 14,
    marginTop: 4,
  },
  commentCard: {
    backgroundColor: "transparent",
    paddingBottom: 0,
  },
  commentRow: {
    flexDirection: "row",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  highlightRow: {
    backgroundColor: "#fef3c7",
    borderRadius: 14,
  },
  replyRow: {
    paddingLeft: 0,
    paddingVertical: 6,
    marginTop: 0,
  },
  repliesContainer: {
    marginTop: 8,
    marginBottom: 4,
    backgroundColor: "transparent",
    borderRadius: 0,
    borderWidth: 0,
    overflow: "visible",
  },
  replyCard: {
    backgroundColor: "transparent",
  },
  replyCardBorder: {
    borderBottomWidth: 0,
    borderBottomColor: "transparent",
  },
  avatarColumn: {
    alignItems: "center",
    flexShrink: 0,
  },
  threadLine: {
    width: 2,
    flex: 1,
    backgroundColor: "#e5e7eb",
    marginTop: 6,
    borderRadius: 1,
    minHeight: 16,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    flexShrink: 0,
  },
  avatarImage: {
    width: 48,
    height: 48,
  },
  replyAvatar: {
    width: 36,
    height: 36,
    borderRadius: 18,
  },
  replyAvatarImage: {
    width: 36,
    height: 36,
  },
  commentContent: {
    flex: 1,
    marginLeft: 12,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 4,
  },
  nameText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
  },
  editedLabel: {
    fontSize: 12,
    color: "#9ca3af",
    marginLeft: 4,
  },
  commentBubble: {
    backgroundColor: "#f3f4f6",
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    marginTop: 4,
    alignSelf: "flex-start",
    maxWidth: "100%",
  },
  commentText: {
    fontSize: 14,
    color: "#374151",
    lineHeight: 20,
  },
  commentFooter: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 6,
    gap: 12,
  },
  timeText: {
    fontSize: 12,
    color: "#9ca3af",
  },
  footerAction: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
  },
  footerActionText: {
    fontSize: 13,
    color: "#9ca3af",
  },
  replyBtnText: {
    fontSize: 13,
    color: "#6b7280",
    fontWeight: "500",
  },
  viewRepliesBtn: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    paddingVertical: 2,
  },
  viewRepliesText: {
    fontSize: 13,
    color: "#194132",
    fontWeight: "600",
  },
  replyChip: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: "#f1f5f9",
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: "#e5e7eb",
  },
  replyChipText: {
    fontSize: 13,
    color: "#6b7280",
  },
  inputBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: "#f3f4f6",
    backgroundColor: "white",
  },
  inputAvatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    marginRight: 12,
    flexShrink: 0,
  },
  textInput: {
    flex: 1,
    backgroundColor: "#f3f4f6",
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
    fontSize: 14,
    color: "#111827",
    maxHeight: 100,
  },
  sendBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 12,
  },
  editContainer: {
    marginTop: 4,
  },
  editInput: {
    fontSize: 15,
    color: "#111827",
    backgroundColor: "#f9fafb",
    borderWidth: 1,
    borderColor: "#e5e7eb",
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
    lineHeight: 22,
    minHeight: 60,
  },
  editButtons: {
    flexDirection: "row",
    gap: 8,
    marginTop: 8,
  },
  editCancelBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#f3f4f6",
  },
  editCancelText: {
    fontSize: 13,
    fontWeight: "600",
    color: "#6b7280",
  },
  editSaveBtn: {
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "#194132",
  },
  editSaveText: {
    fontSize: 13,
    fontWeight: "600",
    color: "white",
  },
  // Options sheet
  optionsSheet: {
    position: "absolute",
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: "white",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 36,
  },
  optionsHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#e5e7eb",
    alignSelf: "center",
    marginTop: 12,
    marginBottom: 8,
  },
  optionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f9fafb",
  },
  optionIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
    marginRight: 14,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
  },
  optionDesc: {
    fontSize: 12,
    color: "#9ca3af",
    marginTop: 1,
  },
  cancelBtn: {
    marginHorizontal: 20,
    marginTop: 16,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
  },
  cancelBtnText: {
    fontWeight: "600",
    color: "#6b7280",
    fontSize: 15,
  },
  // Report modal
  reportModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.4)",
    justifyContent: "flex-end",
  },
  reportSheet: {
    backgroundColor: "white",
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    height: "95%",
  },
  reportHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  reportTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#111827",
  },
  reportSubtitle: {
    fontSize: 15,
    color: "#6b7280",
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 24,
    paddingVertical: 18,
    borderBottomWidth: 1,
    borderBottomColor: "#f9fafb",
  },
  reasonLabel: {
    fontSize: 15,
    color: "#111827",
  },
  reasonSublabel: {
    fontSize: 13,
    color: "#9ca3af",
    marginTop: 3,
  },
  radioCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: "#d1d5db",
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: {
    borderColor: "#194132",
    backgroundColor: "#194132",
  },
  submitReportWrapper: {
    paddingHorizontal: 24,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: "#f3f4f6",
  },
  submitReportBtn: {
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: "#ef4444",
    alignItems: "center",
  },
  submitReportBtnDisabled: {
    backgroundColor: "#f3f4f6",
  },
  submitReportText: {
    fontWeight: "600",
    color: "white",
    fontSize: 16,
  },
  // Block modal
  blockOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.5)",
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
  },
  blockCard: {
    backgroundColor: "white",
    borderRadius: 24,
    padding: 24,
    width: "100%",
    alignItems: "center",
  },
  blockIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: "#fff7ed",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  blockTitle: {
    fontSize: 18,
    fontWeight: "700",
    color: "#111827",
    textAlign: "center",
  },
  blockDesc: {
    fontSize: 14,
    color: "#9ca3af",
    textAlign: "center",
    marginTop: 8,
    lineHeight: 20,
  },
  blockButtons: {
    flexDirection: "row",
    gap: 12,
    marginTop: 24,
    width: "100%",
  },
  blockCancelBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: "#f3f4f6",
    alignItems: "center",
  },
  blockCancelText: {
    fontWeight: "600",
    color: "#6b7280",
  },
  blockConfirmBtn: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: "#f97316",
    alignItems: "center",
  },
  blockConfirmText: {
    fontWeight: "600",
    color: "white",
  },
});
