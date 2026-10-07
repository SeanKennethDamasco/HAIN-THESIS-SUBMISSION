import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Animated,
  Modal,
  ScrollView,
} from "react-native";
import Image from "./CachedImage";
import Text from "./Text";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment, ReportReason } from "../api/feedApi";
import { useFeedStore } from "../store/feedStore";
import { USER_REPORT_REASONS } from "../constants/reportReasons";
import { formatTimeAgo } from "../utils/date";
import { navigateToProfile } from "../utils/navigateToProfile";
import { useAuthStore } from "../store/authStore";
import { hainAlert } from "./hainAlert";

import SheetModal, { SheetSlide } from "./SheetModal";
type Props = {
  post: FeedPost | null;
  currentUser: any;
  highlightCommentId?: string | null;
  parentCommentId?: string | null;
  commentAncestorIds?: string[];
  focusCommentInput?: boolean;
  deletedCommentMessage?: string | null;
  onCommentsCountChange?: (postId: string, count: number) => void;
  onSubmitDone?: () => void;
  /**
   * Embedded under a "Comments" tab: no "Comments" heading (the tab already
   * says it) and no extra bottom space, so the comment box sits right above
   * whatever comes next (e.g. the like bar).
   */
  embedded?: boolean;
};


const COMMENT_REPORT_REASONS: { key: ReportReason; label: string; sublabel: string }[] = [
  { key: "harassment_bullying",    label: "Harassment & Bullying",      sublabel: "e.g., Personal attacks or verbal abuse" },
  { key: "inappropriate_language", label: "Inappropriate Language",      sublabel: "e.g., Profanity or vulgar words" },
  { key: "offensive_content",      label: "Offensive Content",           sublabel: "e.g., Racism or religious disrespect" },
  { key: "health_safety_violations", label: "Health & Safety Violations", sublabel: "e.g., Advice causing food poisoning" },
  { key: "false_information",      label: "False Information",           sublabel: "e.g., Fake ingredients or dangerous steps" },
  { key: "misleading_descriptions", label: "Misleading Descriptions",    sublabel: "e.g., False spice levels or results" },
  { key: "spam_scams",             label: "Spam & Scams",                sublabel: "e.g., Repetitive text or suspicious links" },
  { key: "trolling",               label: "Trolling",                    sublabel: "e.g., Chronic arguing or provoking drama" },
  { key: "off_topic_irrelevant",   label: "Off-Topic / Irrelevant",      sublabel: "e.g., Unrelated topics like politics" },
  { key: "promotional_content",    label: "Promotional Content",         sublabel: "e.g., Unauthorized ads or selling" },
  { key: "other",                  label: "Others",                      sublabel: "" },
];

export default function InlineCommentsBlock({
  post,
  currentUser,
  highlightCommentId,
  parentCommentId,
  commentAncestorIds,
  focusCommentInput,
  deletedCommentMessage,
  onCommentsCountChange,
  onSubmitDone,
  embedded = false,
}: Props) {
  const { reportedCommentIds, markCommentReported } = useFeedStore();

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
  const reportReasons = reportTargetType === "user" ? USER_REPORT_REASONS : COMMENT_REPORT_REASONS;
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(null);
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const editInputRef = useRef<TextInput>(null);
  const reportTargetRef = useRef<PostComment | null>(null);

  const inputRef = useRef<TextInput>(null);
  const listScrollRef = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const commentAncestorKey = JSON.stringify(commentAncestorIds || []);
  const navigation = useNavigation<any>();

  const mentionFor = (comment: PostComment) => `@${String(comment.user.name || "Someone").trim().replace(/\s+/g, "_")} `;
  const normalizeDisplayName = (value: string) => String(value || "").trim().toLowerCase().replace(/[_\s]+/g, " ");

  const mentionUserMap = useMemo(() => {
    const map = new Map<string, string>();
    const allComments = [...comments, ...Object.values(replies).flat()];
    allComments.forEach((comment) => {
      map.set(normalizeDisplayName(comment.user.name), comment.user.id);
    });
    if (currentUser?.user_id || currentUser?.id) {
      const currentName = currentUser?.display_name || currentUser?.name || "";
      map.set(normalizeDisplayName(currentName), currentUser?.user_id || currentUser?.id);
    }
    return map;
  }, [comments, replies, currentUser]);

  const resolveMentionUserId = (mentionToken: string) => {
    const displayName = mentionToken.replace(/^@/, "").replace(/_/g, " ");
    return mentionUserMap.get(normalizeDisplayName(displayName)) || null;
  };

  const ensureReplyMention = (content: string, target: PostComment) => {
    const mention = mentionFor(target).trim();
    const trimmed = content.trim();
    if (trimmed.startsWith(mention)) return trimmed;
    const body = trimmed.replace(/^@\S+\s*/, "");
    return body ? `${mention} ${body}`.trim() : mention;
  };

  const getThreadRootCommentId = (comment: PostComment) => comment.parentCommentId || comment.id;

  const startReply = (comment: PostComment) => {
    setReplyTo(comment);
    const mention = mentionFor(comment);
    setNewComment((prev) => (prev.trim().length > 0 ? prev : mention));
    setTimeout(() => inputRef.current?.focus(), 120);
  };

  useEffect(() => {
    if (!post) return;
    setLoading(true);
    feedApi
      .getComments(post.id)
      .then((rows) => {
        const data = rows || [];
        setComments(data);
        data.forEach((c) => { if (c.isReportedByMe) markCommentReported(c.id); });
      })
      .catch(() => setComments([]))
      .finally(() => setLoading(false));
  }, [post]);

  // Silent background poll — keeps comments & replies fresh every 10s
  useEffect(() => {
    if (!post) return;
    const interval = setInterval(async () => {
      try {
        const rows = await feedApi.getComments(post.id);
        const data = rows || [];
        setComments(data);
        data.forEach((c) => { if (c.isReportedByMe) markCommentReported(c.id); });
        // Re-fetch any currently expanded reply threads
        setExpandedReplies((prev) => {
          if (prev.size === 0) return prev;
          prev.forEach(async (commentId) => {
            try {
              const data = await feedApi.getReplies(post.id, commentId);
              const replyRows = data || [];
              replyRows.forEach((r) => { if (r.isReportedByMe) markCommentReported(r.id); });
              setReplies((r) => ({ ...r, [commentId]: replyRows }));
            } catch {}
          });
          return prev;
        });
      } catch {}
    }, 10_000);
    return () => clearInterval(interval);
  }, [post]);

  useEffect(() => {
    if (!highlightCommentId) return;
    setHighlightedCommentId(highlightCommentId);
    pulse.setValue(0);
    Animated.sequence([
      Animated.timing(pulse, { toValue: 1, duration: 260, useNativeDriver: false }),
      Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: false }),
    ]).start(() => setHighlightedCommentId(null));
  }, [highlightCommentId, pulse]);

  useEffect(() => {
    if (!post || !highlightedCommentId) return;
    const target = comments.find((comment) => comment.id === highlightedCommentId);
    if (target && target.repliesCount > 0 && !expandedReplies.has(target.id) && !loadingReplies[target.id]) {
      toggleReplies(target.id);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post, highlightedCommentId, comments, expandedReplies, loadingReplies]);

  useEffect(() => {
    if (!post || !parentCommentId || !highlightCommentId) return;
    if (!expandedReplies.has(parentCommentId) && !loadingReplies[parentCommentId]) {
      loadReplies(parentCommentId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post, parentCommentId, highlightCommentId]);

  useEffect(() => {
    if (!post || !highlightCommentId || !commentAncestorIds?.length) return;
    let cancelled = false;
    const loadPath = async () => {
      const parentsToExpand = commentAncestorIds.filter((id) => id !== highlightCommentId);
      for (const id of parentsToExpand) {
        if (cancelled) return;
        await loadReplies(id);
      }
    };
    loadPath();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [post, highlightCommentId, commentAncestorKey]);

  useEffect(() => {
    if (!focusCommentInput) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [focusCommentInput, highlightCommentId]);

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
      const replyRows = data || [];
      replyRows.forEach((r) => { if (r.isReportedByMe) markCommentReported(r.id); });
      setReplies((prev) => ({ ...prev, [commentId]: replyRows }));
      setExpandedReplies((prev) => new Set(prev).add(commentId));
      if (highlightCommentId && (data || []).some((reply) => reply.id === highlightCommentId)) {
        setHighlightedCommentId(highlightCommentId);
        pulse.setValue(0);
        Animated.sequence([
          Animated.timing(pulse, { toValue: 1, duration: 260, useNativeDriver: false }),
          Animated.timing(pulse, { toValue: 0, duration: 1400, useNativeDriver: false }),
        ]).start(() => setHighlightedCommentId(null));
      }
    } catch {
      hainAlert("Error", "Could not load replies.");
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
    const content = newComment.trim();
    const tempId = `temp-${Date.now()}`;
    const replyingTo = replyTo;
    const optimisticUser = {
      id: currentUser?.user_id || currentUser?.id || "me",
      name: currentUser?.display_name || "Someone",
      avatar: currentUser?.profile_image_url || null,
      isVerified: !!currentUser?.is_verified,
      isPremium: currentUser?.subscription_tier === "premium",
      subscription_tier: currentUser?.subscription_tier || "free",
      isFollowing: false,
      followStatus: "none" as const,
    };
    setSubmitting(true);
    try {
      if (replyingTo) {
        const parentId = replyingTo.id;
        const threadRootId = getThreadRootCommentId(replyingTo);
        const serverParentId = parentId.startsWith("temp-") ? threadRootId : parentId;
        const sendContent = ensureReplyMention(content, replyingTo);
        const optimisticReply: PostComment = {
          id: tempId,
          postId: post.id,
          parentCommentId: threadRootId,
          content: sendContent,
          likesCount: 0,
          isLiked: false,
          repliesCount: 0,
          isEdited: false,
          editedAt: null,
          createdAt: new Date().toISOString(),
          user: optimisticUser,
        };
        setReplies((prev) => ({ ...prev, [threadRootId]: [...(prev[threadRootId] || []), optimisticReply] }));
        setExpandedReplies((prev) => new Set(prev).add(threadRootId));
        updateLoadedCommentById(threadRootId, (comment) => ({ ...comment, repliesCount: comment.repliesCount + 1 }));
        setNewComment("");
        setReplyTo(null);
        const result = await feedApi.addReply(post.id, serverParentId, sendContent);
        setReplies((prev) => ({
          ...prev,
          [threadRootId]: (prev[threadRootId] || []).map((reply) => (reply.id === tempId ? result.reply : reply)),
        }));
        updateLoadedCommentById(threadRootId, (comment) => ({ ...comment, repliesCount: result.repliesCount }));
        if (parentId !== threadRootId) {
          updateLoadedCommentById(parentId, (comment) => ({ ...comment, repliesCount: (result.parentRepliesCount ?? comment.repliesCount + 1) }));
        }
      } else {
        const optimisticComment: PostComment = {
          id: tempId,
          postId: post.id,
          parentCommentId: null,
          content,
          likesCount: 0,
          isLiked: false,
          repliesCount: 0,
          isEdited: false,
          editedAt: null,
          createdAt: new Date().toISOString(),
          user: optimisticUser,
        };
        setComments((prev) => [...prev, optimisticComment]);
        setNewComment("");
        // Show the new comment (it's added at the bottom of the list).
        if (embedded) setTimeout(() => listScrollRef.current?.scrollToEnd({ animated: true }), 150);
        const result = await feedApi.addComment(post.id, content);
        setComments((prev) => prev.map((comment) => (comment.id === tempId ? result.comment : comment)));
        onCommentsCountChange?.(post.id, result.commentsCount);
      }
      onSubmitDone?.();
    } catch (error: any) {
      if (replyingTo) {
        const parentId = replyingTo.id;
        const threadRootId = getThreadRootCommentId(replyingTo);
        setReplies((prev) => ({
          ...prev,
          [threadRootId]: (prev[threadRootId] || []).filter((reply) => reply.id !== tempId),
        }));
        updateLoadedCommentById(threadRootId, (comment) => ({ ...comment, repliesCount: Math.max(0, comment.repliesCount - 1) }));
        if (parentId !== threadRootId) {
          updateLoadedCommentById(parentId, (comment) => ({ ...comment, repliesCount: Math.max(0, comment.repliesCount - 1) }));
        }
      } else {
        setComments((prev) => prev.filter((comment) => comment.id !== tempId));
      }
      setNewComment(content);
      hainAlert("Error", error?.response?.data?.error || "Could not submit comment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleReportComment = async () => {
    const target = reportTargetRef.current;
    if (!post || !target || !reportReason) return;
    if (reportReason === "other" && !otherReasonText.trim()) return;

    const targetId   = target.id;
    const targetUser = target.user.id;
    const reason     = reportReason as ReportReason;
    const extraText  = reason === "other" ? otherReasonText.trim() : undefined;
    const isComment  = reportTargetType === "comment";

    // Optimistic: close immediately + mark cross-screen
    setShowReportSheet(false);
    setCommentOptions(null);
    setReportReason("");
    setOtherReasonText("");
    if (isComment) markCommentReported(targetId);

    try {
      if (isComment) {
        await feedApi.reportComment(post.id, targetId, reason, extraText);
      } else {
        await feedApi.reportUser(targetUser, reason, extraText);
      }
      hainAlert("Reported", "Thank you for your report.");
    } catch (err: any) {
      const msg: string = err?.response?.data?.error ?? "";
      if (!msg.toLowerCase().includes("already reported")) {
        hainAlert("Error", msg || "Could not submit report.");
      }
    }
  };

  const startEditComment = (comment: PostComment) => {
    setCommentOptions(null);
    setEditingCommentId(comment.id);
    setEditText(comment.content);
    setTimeout(() => editInputRef.current?.focus(), 150);
  };

  const cancelEdit = () => {
    setEditingCommentId(null);
    setEditText("");
  };

  const handleSaveEdit = async () => {
    if (!post || !editingCommentId || !editText.trim() || savingEdit) return;
    setSavingEdit(true);
    try {
      const result = await feedApi.editComment(post.id, editingCommentId, editText.trim());
      const updater = (c: PostComment): PostComment =>
        c.id === editingCommentId
          ? { ...c, content: result.content, isEdited: true, editedAt: result.editedAt }
          : c;
      setComments((prev) => prev.map(updater));
      setReplies((prev) => {
        const next = { ...prev };
        Object.keys(next).forEach((pid) => {
          next[pid] = (next[pid] || []).map(updater);
        });
        return next;
      });
      setEditingCommentId(null);
      setEditText("");
    } catch (err: any) {
      hainAlert("Error", err?.response?.data?.error || "Could not save edit.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteComment = (comment: PostComment) => {
    if (!post) return;
    hainAlert(
      "Delete Comment",
      "Are you sure you want to delete this comment?",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: async () => {
            setCommentOptions(null);
            setDeletingCommentId(comment.id);
            try {
              const result = await feedApi.deleteComment(post.id, comment.id);
              if (comment.parentCommentId) {
                // It's a reply — remove from its parent's replies list
                setReplies((prev) => ({
                  ...prev,
                  [comment.parentCommentId!]: (prev[comment.parentCommentId!] || []).filter(
                    (r) => r.id !== comment.id
                  ),
                }));
                // Update the parent comment's repliesCount
                updateLoadedCommentById(comment.parentCommentId, (c) => ({
                  ...c,
                  repliesCount: Math.max(0, result.repliesCount),
                }));
              } else {
                // It's a top-level comment
                setComments((prev) => prev.filter((c) => c.id !== comment.id));
                // Remove any loaded replies for this comment
                setReplies((prev) => {
                  const next = { ...prev };
                  delete next[comment.id];
                  return next;
                });
                onCommentsCountChange?.(post.id, result.commentsCount);
              }
            } catch (err: any) {
              hainAlert("Error", err?.response?.data?.error || "Could not delete comment.");
            } finally {
              setDeletingCommentId(null);
            }
          },
        },
      ]
    );
  };

  const renderActionSheet = () => {
    const isOwnComment =
      commentOptions?.user.id === (currentUser?.user_id || currentUser?.id);

    return (
      <Modal visible={!!commentOptions} transparent animationType="fade" onRequestClose={() => setCommentOptions(null)}>
        <TouchableOpacity
          activeOpacity={1}
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", justifyContent: "flex-end" }}
          onPress={() => setCommentOptions(null)}
        >
          <View style={{ backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingBottom: 24 }}>
            <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 10, marginBottom: 14 }} />
            <Text style={{ paddingHorizontal: 20, fontSize: 12, color: "#9ca3af", marginBottom: 12, textTransform: "uppercase", letterSpacing: 1 }}>
              Comment options
            </Text>

            {isOwnComment ? (
              /* ── OWN COMMENT: Edit + Delete ── */
              <>
                <TouchableOpacity
                  style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
                  onPress={() => commentOptions && startEditComment(commentOptions)}
                >
                  <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#e8f5f0", alignItems: "center", justifyContent: "center", marginRight: 12 }}>
                    <Ionicons name="pencil-outline" size={18} color="#194132" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>Edit Comment</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>Change your comment text</Text>
                  </View>
                </TouchableOpacity>
                <TouchableOpacity
                  style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
                  onPress={() => commentOptions && handleDeleteComment(commentOptions)}
                >
                  <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#fef2f2", alignItems: "center", justifyContent: "center", marginRight: 12 }}>
                    <Ionicons name="trash-outline" size={18} color="#ef4444" />
                  </View>
                  <View>
                    <Text style={{ fontSize: 15, fontWeight: "700", color: "#ef4444" }}>Delete Comment</Text>
                    <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>This cannot be undone</Text>
                  </View>
                </TouchableOpacity>
              </>
            ) : (
              /* ── OTHER'S COMMENT: Report options ── */
              <>
                {commentOptions && reportedCommentIds.has(commentOptions.id) ? (
                  <View style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center", opacity: 0.45 }}>
                    <View style={{ width: 40, height: 40, borderRadius: 14, backgroundColor: "#f3f4f6", alignItems: "center", justifyContent: "center", marginRight: 12 }}>
                      <Ionicons name="flag-outline" size={18} color="#9ca3af" />
                    </View>
                    <View>
                      <Text style={{ fontSize: 15, fontWeight: "700", color: "#9ca3af" }}>Already Reported</Text>
                      <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>This comment is under review</Text>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
                    onPress={() => {
                      if (!commentOptions) return;
                      reportTargetRef.current = commentOptions;
                      setCommentOptions(null);
                      setReportTargetType("comment");
                      setReportReason("");
                      setOtherReasonText("");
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
                )}
                <TouchableOpacity
                  style={{ paddingHorizontal: 20, paddingVertical: 14, flexDirection: "row", alignItems: "center" }}
                  onPress={() => {
                    if (!commentOptions) return;
                    reportTargetRef.current = commentOptions;
                    setCommentOptions(null);
                    setReportTargetType("user");
                    setReportReason("");
                    setOtherReasonText("");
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
              </>
            )}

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
  };

  const renderReportSheet = () => (
    <SheetModal visible={showReportSheet} animationType="slide" transparent={true} onRequestClose={() => { setShowReportSheet(false); reportTargetRef.current = null; }}>
      <View style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)", paddingTop: insets.top }}>
      <SheetSlide style={{ flex: 1, backgroundColor: "white", borderTopLeftRadius: 20, borderTopRightRadius: 20, overflow: "hidden" }}>
        <View style={{ width: 40, height: 4, borderRadius: 2, backgroundColor: "#e5e7eb", alignSelf: "center", marginTop: 12, marginBottom: 4 }} />
        {/* Header */}
        <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}>
          <TouchableOpacity onPress={() => { setShowReportSheet(false); setCommentOptions(null); }} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Ionicons name="arrow-back" size={22} color="#374151" />
          </TouchableOpacity>
          <Text style={{ flex: 1, textAlign: "center", fontSize: 16, fontWeight: "700", color: "#111827" }}>
            Report {reportTargetType === "user" ? "User" : "Comment"}
          </Text>
          <View style={{ width: 22 }} />
        </View>
        <Text style={{ fontSize: 14, color: "#6b7280", paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
          Why are you reporting this {reportTargetType === "user" ? "user" : "comment"}?
        </Text>
        <ScrollView showsVerticalScrollIndicator={false} style={{ flex: 1 }}>
          {reportReasons.map((reason) => (
            <TouchableOpacity
              key={reason.key}
              style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 20, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: "#f3f4f6" }}
              onPress={() => setReportReason(reason.key)}
            >
              <View style={{ flex: 1, marginRight: 12 }}>
                <Text style={{ fontSize: 15, fontWeight: "700", color: "#111827" }}>{reason.label}</Text>
                {reason.sublabel ? (
                  <Text style={{ fontSize: 12, color: "#9ca3af", marginTop: 2 }}>{reason.sublabel}</Text>
                ) : null}
              </View>
              <View style={{ width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: reportReason === reason.key ? "#194132" : "#d1d5db", alignItems: "center", justifyContent: "center" }}>
                {reportReason === reason.key ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: "#194132" }} /> : null}
              </View>
            </TouchableOpacity>
          ))}
          {reportReason === "other" && (
            <View style={{ paddingHorizontal: 20, paddingTop: 16, paddingBottom: 8 }}>
              <TextInput
                value={otherReasonText}
                onChangeText={setOtherReasonText}
                placeholder="Please describe the issue..."
                placeholderTextColor="#9ca3af"
                multiline
                textAlignVertical="top"
                style={{ minHeight: 96, borderWidth: 1, borderColor: "#e5e7eb", borderRadius: 14, padding: 14, fontSize: 14, color: "#111827", lineHeight: 20 }}
              />
            </View>
          )}
          <View style={{ height: 16 }} />
        </ScrollView>
        <View style={{ padding: 20, paddingBottom: insets.bottom + 20 }}>
          <TouchableOpacity
            disabled={!reportReason || (reportReason === "other" && !otherReasonText.trim())}
            onPress={handleReportComment}
            style={{
              backgroundColor: !reportReason || (reportReason === "other" && !otherReasonText.trim()) ? "#f3f4f6" : "#ef4444",
              borderRadius: 14,
              paddingVertical: 14,
              alignItems: "center",
            }}
          >
            <Text style={{ color: !reportReason || (reportReason === "other" && !otherReasonText.trim()) ? "#9ca3af" : "white", fontWeight: "700", fontSize: 14 }}>
              Submit Report
            </Text>
          </TouchableOpacity>
        </View>
      </SheetSlide>
      </View>
    </SheetModal>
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
    const isDeleting = deletingCommentId === item.id;
    const isReply = depth > 0;
    const hasReplies = item.repliesCount > 0;
    const threadIndent = 0;
    const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.01] });
    const highlightBg = pulse.interpolate({ inputRange: [0, 1], outputRange: ["rgba(255,255,255,0)", "rgba(254,243,199,0.98)"] });

    const renderMentionedContent = (content: string) => {
      const match = content.match(/^(@[^\s]+)\s*(.*)$/);
      if (!match) {
        return <Text style={{ fontSize: isReply ? 13.5 : 14, color: "#374151", lineHeight: isReply ? 18 : 20 }}>{content}</Text>;
      }

      const mentionToken = match[1];
      const rest = match[2] || "";
      const displayMention = mentionToken.replace(/_/g, " ");
      const targetUserId = resolveMentionUserId(mentionToken);

      return (
        <Text style={{ fontSize: isReply ? 13.5 : 14, color: "#374151", lineHeight: isReply ? 18 : 20 }}>
          <Text
            style={{ color: "#194132", fontWeight: "700" }}
            onPress={targetUserId ? () => navigateToProfile(navigation, targetUserId, useAuthStore.getState().user?.user_id) : undefined}
          >
            {displayMention}
          </Text>
          {rest ? ` ${rest}` : ""}
        </Text>
      );
    };

    return (
      <Animated.View
        style={{
          marginBottom: isReply ? 8 : 14,
          paddingVertical: 2,
          paddingHorizontal: isHighlighted ? 8 : 0,
          borderRadius: 16,
          backgroundColor: isHighlighted ? highlightBg : "transparent",
          transform: isHighlighted ? [{ scale }] : undefined,
          opacity: isDeleting ? 0.4 : 1,
          minWidth: 0,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", minWidth: 0 }}>
          {isReply ? (
            <View style={{ width: 0 }} />
          ) : null}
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
          <View style={{ flex: 1, marginLeft: 10, minWidth: 0, flexShrink: 1 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <Text style={{ fontSize: isReply ? 12.5 : 13.5, fontWeight: "700", color: "#111827", flex: 1 }}>
                {item.user.name}
              </Text>
              {editingCommentId !== item.id && (
                <>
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
                </>
              )}
            </View>

            {editingCommentId === item.id ? (
              /* ── Inline edit mode ── */
              <View style={{ marginTop: 6 }}>
                <TextInput
                  ref={editInputRef}
                  value={editText}
                  onChangeText={setEditText}
                  multiline
                  textAlignVertical="top"
                  style={{
                    backgroundColor: "#f3f4f6", borderRadius: 12,
                    paddingHorizontal: 12, paddingVertical: 8,
                    fontSize: isReply ? 13.5 : 14, color: "#111827",
                    borderWidth: 1.5, borderColor: "#194132",
                    minHeight: 40, maxHeight: 120,
                  }}
                />
                <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                  <TouchableOpacity
                    onPress={cancelEdit}
                    style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, backgroundColor: "#f3f4f6" }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#6b7280" }}>Cancel</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={handleSaveEdit}
                    disabled={savingEdit || !editText.trim()}
                    style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 10, backgroundColor: "#194132", opacity: savingEdit || !editText.trim() ? 0.5 : 1 }}
                  >
                    {savingEdit
                      ? <ActivityIndicator size="small" color="white" />
                      : <Text style={{ fontSize: 12.5, fontWeight: "700", color: "white" }}>Save</Text>
                    }
                  </TouchableOpacity>
                </View>
              </View>
            ) : (
              /* ── Normal display mode ── */
              <View style={{ backgroundColor: "#f3f4f6", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 8, marginTop: 6, alignSelf: "flex-start", maxWidth: "100%", flexShrink: 1 }}>
                {renderMentionedContent(item.content)}
                {item.isEdited && (
                  <Text style={{ fontSize: 10.5, color: "#9ca3af", marginTop: 3 }}>(edited)</Text>
                )}
              </View>
            )}

            {editingCommentId !== item.id && (
              <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, gap: 12 }}>
                <Text style={{ fontSize: 11.5, color: "#9ca3af" }}>{formatTimeAgo(item.createdAt)}</Text>
                <TouchableOpacity onPress={() => onReply?.()}>
                  <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#194132" }}>Reply</Text>
                </TouchableOpacity>
                {!isReply && hasReplies && (
                  <TouchableOpacity onPress={() => toggleReplies(item.id)}>
                    <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#6b7280" }}>
                      {expandedReplies.has(item.id)
                        ? "Hide replies"
                        : `View ${item.repliesCount} ${item.repliesCount === 1 ? "reply" : "replies"}`}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            )}
          </View>
        </View>

        {!isReply && expandedReplies.has(item.id) && (
          <View
            style={{
              marginTop: 8,
              marginLeft: 14,
              paddingLeft: 14,
              borderLeftWidth: 1,
              borderLeftColor: "#e5e7eb",
              position: "relative",
              zIndex: 1,
              minWidth: 0,
            }}
          >
            {(replies[item.id] || []).map((reply) => (
              <View key={reply.id} style={{ marginTop: 2, minWidth: 0 }}>
                <CommentRow
                  item={reply}
                  depth={depth + 1}
                  onReply={() => startReply(reply)}
                />
              </View>
            ))}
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

  // Embedded screens already pad their content, so don't add more.
  const sidePadding = embedded ? 0 : 20;

  return (
    <View
      style={{
        // Embedded: fill the space given, so only the list scrolls and the
        // comment box stays pinned underneath it.
        flex: embedded ? 1 : undefined,
        paddingTop: embedded ? 0 : 20,
        paddingBottom: embedded ? 0 : 8 + insets.bottom,
      }}
    >
      {!embedded && (
        <Text style={{ fontSize: 16, fontWeight: "700", color: "#111827", marginBottom: 14, paddingHorizontal: 20 }}>
          Comments{post.commentsCount ? ` (${post.commentsCount})` : ""}
        </Text>
      )}

      <ScrollView
        // Embedded: the comment list scrolls on its own. Otherwise it's part
        // of the parent's scroll (scrollEnabled off, sized to its content).
        ref={listScrollRef}
        style={embedded ? { flex: 1 } : undefined}
        scrollEnabled={embedded}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingHorizontal: sidePadding, paddingBottom: embedded ? 8 : 0 }}
      >
        {deletedCommentMessage ? (
          <View style={{ alignItems: "center", justifyContent: "center", paddingVertical: 18, paddingHorizontal: 16, marginBottom: 12, borderRadius: 18, backgroundColor: "#f8fafc", borderWidth: 1, borderColor: "#e5e7eb" }}>
            <View style={{ width: 38, height: 38, borderRadius: 19, backgroundColor: "#e0f2fe", alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="chatbubble-ellipses-outline" size={20} color="#2563eb" />
            </View>
            <Text style={{ marginTop: 10, fontSize: 14, fontWeight: "700", color: "#374151", textAlign: "center" }}>
              Comment unavailable
            </Text>
            <Text style={{ marginTop: 4, fontSize: 12.5, color: "#6b7280", textAlign: "center", lineHeight: 18 }}>
              {deletedCommentMessage}
            </Text>
          </View>
        ) : null}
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
              onReply={() => startReply(comment)}
            />
          ))
        )}
      </ScrollView>

      {replyTo && (
        <View style={{ flexDirection: "row", alignItems: "center", marginTop: 8, marginBottom: 10, marginHorizontal: sidePadding, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 16, backgroundColor: "#f3f4f6" }}>
          <Text style={{ flex: 1, fontSize: 12.5, color: "#4b5563" }}>
            Replying to <Text style={{ fontWeight: "700" }}>@{replyTo.user.name}</Text>
          </Text>
          <TouchableOpacity onPress={() => setReplyTo(null)}>
            <Ionicons name="close" size={16} color="#6b7280" />
          </TouchableOpacity>
        </View>
      )}

      <View style={{ flexDirection: "row", alignItems: "center", marginTop: 6, paddingHorizontal: sidePadding, paddingBottom: 12 }}>
        <View style={{ width: 38, height: 38, borderRadius: 19, overflow: "hidden", marginRight: 10, backgroundColor: "#f3f4f6" }}>
          {currentUser?.profile_image_url ? (
            <Image source={{ uri: currentUser.profile_image_url }} style={{ width: 38, height: 38 }} />
          ) : (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="person" size={18} color="#9ca3af" />
            </View>
          )}
        </View>
        <TextInput
          ref={inputRef}
          value={newComment}
          onChangeText={setNewComment}
          placeholder={replyTo ? `Reply to @${replyTo.user.name}...` : "Write a comment..."}
          placeholderTextColor="#9ca3af"
          multiline
          style={{ flex: 1, backgroundColor: "#f3f4f6", borderRadius: 20, paddingHorizontal: 16, paddingVertical: 8, fontSize: 14, color: "#111827", maxHeight: 100 }}
        />
        <TouchableOpacity
          onPress={submitComment}
          disabled={!newComment.trim() || submitting}
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            alignItems: "center",
            justifyContent: "center",
            marginLeft: 10,
            backgroundColor: newComment.trim() ? "#194132" : "#e5e7eb",
          }}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="white" />
          ) : (
            <Ionicons name="send" size={15} color={newComment.trim() ? "white" : "#9ca3af"} />
          )}
        </TouchableOpacity>
      </View>

      {renderActionSheet()}
      {renderReportSheet()}
    </View>
  );
}
