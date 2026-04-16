import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  View,
  Text,
  FlatList,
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
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment, ReportReason } from "../api/feedApi";

const REPORT_REASONS: { key: ReportReason; label: string }[] = [
  { key: "spam", label: "Spam" },
  { key: "inappropriate", label: "Inappropriate Content" },
  { key: "harassment", label: "Harassment or Bullying" },
  { key: "false_info", label: "False Information" },
  { key: "other", label: "Other" },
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
}

export default function CommentModal({
  visible,
  onClose,
  post,
  currentUser,
  onCommentsCountChange,
}: CommentModalProps) {
  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState("");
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
  const [reportReason, setReportReason] = useState<ReportReason | "">("");
  const [submittingReport, setSubmittingReport] = useState(false);
  const [showBlockConfirm, setShowBlockConfirm] = useState(false);
  const [blockingUser, setBlockingUser] = useState(false);

  const inputRef = useRef<TextInput>(null);

  // Fetch comments when modal opens
  useEffect(() => {
    if (visible && post) {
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
    }
  }, [visible, post]);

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
        const result = await feedApi.addReply(post.id, replyTo.id, newComment.trim());
        // Update replies list for the parent
        setReplies((prev) => ({
          ...prev,
          [replyTo.id]: [...(prev[replyTo.id] || []), result.reply],
        }));
        // Ensure replies are expanded
        setExpandedReplies((prev) => new Set([...prev, replyTo.id]));
        // Update repliesCount on parent comment
        setComments((prev) =>
          prev.map((c) =>
            c.id === replyTo.id ? { ...c, repliesCount: result.repliesCount } : c
          )
        );
        setReplyTo(null);
      } else {
        const result = await feedApi.addComment(post.id, newComment.trim());
        setComments((prev) => [...prev, result.comment]);
        onCommentsCountChange?.(post.id, result.commentsCount);
      }
      setNewComment("");
    } catch {
      Alert.alert("Error", "Could not submit comment.");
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
                setComments((prev) =>
                  prev.map((c) =>
                    c.id === comment.parentCommentId
                      ? { ...c, repliesCount: result.repliesCount }
                      : c
                  )
                );
              } else {
                setComments((prev) => prev.filter((c) => c.id !== comment.id));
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
      wasLiked
        ? await feedApi.unlikeComment(post.id, comment.id)
        : await feedApi.likeComment(post.id, comment.id);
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
    setSubmittingReport(true);
    try {
      await feedApi.reportComment(post.id, commentOptions.id, reportReason as ReportReason);
      setShowReportModal(false);
      setReportReason("");
      setCommentOptions(null);
      Alert.alert("Reported", "Thank you for your report.");
    } catch {
      Alert.alert("Error", "Could not submit report.");
    } finally {
      setSubmittingReport(false);
    }
  };

  const handleBlockUser = async () => {
    if (!commentOptions || blockingUser) return;
    setBlockingUser(true);
    try {
      await feedApi.blockUser(commentOptions.user.id);
      setShowBlockConfirm(false);
      setCommentOptions(null);
      // Remove all comments by this user from the list
      setComments((prev) => prev.filter((c) => c.user.id !== commentOptions.user.id));
    } catch {
      Alert.alert("Error", "Could not block user.");
    } finally {
      setBlockingUser(false);
    }
  };

  const isOwnComment = (comment: PostComment) =>
    currentUser?.user_id === comment.user.id;

  // Render a single comment or reply row
  const renderCommentRow = (item: PostComment, isReply: boolean) => {
    const isEditing = editingComment?.id === item.id;
    const isOwn = isOwnComment(item);

    return (
      <View
        key={item.id}
        style={[
          styles.commentRow,
          isReply && styles.replyRow,
        ]}
      >
        {/* Avatar */}
        <View style={styles.avatar}>
          {item.user.avatar ? (
            <Image source={{ uri: item.user.avatar }} style={styles.avatarImage} />
          ) : (
            <Ionicons name="person" size={22} color="#9ca3af" />
          )}
        </View>

        {/* Content area */}
        <View style={styles.commentContent}>
          {/* Name + verified */}
          <View style={styles.nameRow}>
            <Text style={styles.nameText}>{item.user.name}</Text>
            {item.user.isVerified && (
              <View style={styles.verifiedBadge}>
                <Ionicons name="checkmark" size={9} color="white" />
              </View>
            )}
            {item.isEdited && (
              <Text style={styles.editedLabel}> · edited</Text>
            )}
          </View>

          {/* Comment text or edit input */}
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
            <Text style={styles.commentText}>{item.content}</Text>
          )}

          {/* Footer */}
          {!isEditing && (
            <View style={styles.commentFooter}>
              <Text style={styles.timeText}>{formatTimeAgo(item.createdAt)}</Text>

              {/* Like */}
              <TouchableOpacity
                style={styles.footerAction}
                onPress={() => handleToggleLike(item, isReply)}
                activeOpacity={0.6}
              >
                <Ionicons
                  name={item.isLiked ? "heart" : "heart-outline"}
                  size={14}
                  color={item.isLiked ? "#ef4444" : "#9ca3af"}
                />
                {item.likesCount > 0 && (
                  <Text style={[styles.footerActionText, item.isLiked && { color: "#ef4444" }]}>
                    {item.likesCount}
                  </Text>
                )}
              </TouchableOpacity>

              {/* Reply (only on top-level) */}
              {!isReply && (
                <TouchableOpacity
                  style={styles.footerAction}
                  onPress={() => {
                    setReplyTo(item);
                    setTimeout(() => inputRef.current?.focus(), 100);
                  }}
                  activeOpacity={0.6}
                >
                  <Text style={styles.replyBtnText}>Reply</Text>
                </TouchableOpacity>
              )}

              {/* 3-dot options */}
              <TouchableOpacity
                style={styles.footerAction}
                onPress={() => setCommentOptions(item)}
                activeOpacity={0.6}
              >
                <Ionicons name="ellipsis-horizontal" size={14} color="#9ca3af" />
              </TouchableOpacity>
            </View>
          )}

          {/* "View X replies" toggle (only top-level) */}
          {!isReply && item.repliesCount > 0 && !isEditing && (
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
          {!isReply && expandedReplies.has(item.id) && (
            <View>
              {(replies[item.id] || []).map((reply) => renderCommentRow(reply, true))}
            </View>
          )}
        </View>
      </View>
    );
  };

  const renderComment = ({ item }: { item: PostComment }) => renderCommentRow(item, false);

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
                  <Text style={styles.countText}>{post.commentsCount}</Text>
                )}
              </View>

              {/* Comment list */}
              {loadingComments ? (
                <View style={styles.centeredLoader}>
                  <ActivityIndicator size="large" color="#194132" />
                </View>
              ) : (
                <FlatList
                  data={comments}
                  extraData={comments}
                  renderItem={renderComment}
                  keyExtractor={(item) => item.id}
                  style={{ flex: 1 }}
                  contentContainerStyle={{ paddingBottom: 8, flexGrow: 1 }}
                  showsVerticalScrollIndicator={false}
                  keyboardShouldPersistTaps="handled"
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
                  { paddingBottom: Platform.OS === "ios" ? 24 : 12 },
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
                    setReportReason("");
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
                    setShowBlockConfirm(true);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#fff7ed" }]}>
                    <Ionicons name="ban-outline" size={20} color="#f97316" />
                  </View>
                  <View>
                    <Text style={styles.optionLabel}>Block User</Text>
                    <Text style={styles.optionDesc}>
                      Block {commentOptions?.user.name} from your feed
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
            <View style={styles.reportHeader}>
              <TouchableOpacity onPress={() => setShowReportModal(false)}>
                <Ionicons name="arrow-back" size={22} color="#374151" />
              </TouchableOpacity>
              <Text style={styles.reportTitle}>Report Comment</Text>
              <View style={{ width: 22 }} />
            </View>
            <Text style={styles.reportSubtitle}>Why are you reporting this comment?</Text>
            {REPORT_REASONS.map((reason) => (
              <TouchableOpacity
                key={reason.key}
                style={styles.reasonRow}
                onPress={() => setReportReason(reason.key)}
              >
                <Text style={styles.reasonLabel}>{reason.label}</Text>
                <View
                  style={[
                    styles.radioCircle,
                    reportReason === reason.key && styles.radioSelected,
                  ]}
                >
                  {reportReason === reason.key && (
                    <Ionicons name="checkmark" size={12} color="white" />
                  )}
                </View>
              </TouchableOpacity>
            ))}
            <TouchableOpacity
              style={[
                styles.submitReportBtn,
                !reportReason && styles.submitReportBtnDisabled,
              ]}
              onPress={handleReportComment}
              disabled={!reportReason || submittingReport}
            >
              {submittingReport ? (
                <ActivityIndicator size="small" color="white" />
              ) : (
                <Text
                  style={[
                    styles.submitReportText,
                    !reportReason && { color: "#9ca3af" },
                  ]}
                >
                  Submit Report
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      {/* Block Confirm Modal */}
      <Modal
        visible={showBlockConfirm}
        animationType="fade"
        transparent
        onRequestClose={() => setShowBlockConfirm(false)}
      >
        <View style={styles.blockOverlay}>
          <View style={styles.blockCard}>
            <View style={styles.blockIcon}>
              <Ionicons name="ban-outline" size={28} color="#f97316" />
            </View>
            <Text style={styles.blockTitle}>
              Block {commentOptions?.user.name}?
            </Text>
            <Text style={styles.blockDesc}>
              Their comments and posts will no longer be visible to you.
            </Text>
            <View style={styles.blockButtons}>
              <TouchableOpacity
                style={styles.blockCancelBtn}
                onPress={() => setShowBlockConfirm(false)}
                disabled={blockingUser}
              >
                <Text style={styles.blockCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.blockConfirmBtn}
                onPress={handleBlockUser}
                disabled={blockingUser}
              >
                {blockingUser ? (
                  <ActivityIndicator size="small" color="white" />
                ) : (
                  <Text style={styles.blockConfirmText}>Block</Text>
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
  commentRow: {
    flexDirection: "row",
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  replyRow: {
    paddingLeft: 0,
    paddingVertical: 12,
    marginTop: 4,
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
  commentContent: {
    flex: 1,
    marginLeft: 12,
  },
  nameRow: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 4,
  },
  nameText: {
    fontSize: 15,
    fontWeight: "600",
    color: "#111827",
  },
  verifiedBadge: {
    marginLeft: 5,
    width: 15,
    height: 15,
    borderRadius: 8,
    backgroundColor: "#194132",
    alignItems: "center",
    justifyContent: "center",
  },
  editedLabel: {
    fontSize: 12,
    color: "#9ca3af",
    marginLeft: 4,
  },
  commentText: {
    fontSize: 15,
    color: "#374151",
    lineHeight: 22,
  },
  commentFooter: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 8,
    flexWrap: "wrap",
    gap: 12,
  },
  timeText: {
    fontSize: 13,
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
    paddingBottom: 40,
  },
  reportHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  reportTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },
  reportSubtitle: {
    fontSize: 14,
    color: "#6b7280",
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  reasonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f9fafb",
  },
  reasonLabel: {
    fontSize: 14,
    color: "#111827",
  },
  radioCircle: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 2,
    borderColor: "#d1d5db",
    alignItems: "center",
    justifyContent: "center",
  },
  radioSelected: {
    borderColor: "#194132",
    backgroundColor: "#194132",
  },
  submitReportBtn: {
    marginHorizontal: 20,
    marginTop: 16,
    paddingVertical: 14,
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
    fontSize: 15,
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
