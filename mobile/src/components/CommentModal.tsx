import React, { useState, useEffect, useCallback, useRef, useMemo } from "react";
import {
  View,
  FlatList,
  ScrollView,
  TouchableOpacity,
  Modal,
  Platform,
  TextInput,
  ActivityIndicator,
  StyleSheet,
  Keyboard,
  Animated,
} from "react-native";
import KeyboardAvoidingView from "./KeyboardAvoidingView";
import Image from "./CachedImage";
import Text from "./Text";
import * as ImagePicker from "expo-image-picker";
import { uploadApi } from "../api/uploadApi";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useNavigation } from "@react-navigation/native";
import { Ionicons } from "@expo/vector-icons";
import { feedApi, FeedPost, PostComment, ReportReason } from "../api/feedApi";
import { useFeedStore } from "../store/feedStore";
import UserBadge from "./UserBadge";
import { USER_REPORT_REASONS } from "../constants/reportReasons";
import { formatTimeAgo } from "../utils/date";
import { navigateToProfile } from "../utils/navigateToProfile";
import { useAuthStore } from "../store/authStore";
import { hainAlert } from "./hainAlert";

import SheetModal, { SheetSlide } from "./SheetModal";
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


interface CommentModalProps {
  visible: boolean;
  onClose: () => void;
  post: FeedPost | null;
  currentUser: any;
  onCommentsCountChange?: (postId: string, count: number) => void;
  highlightCommentId?: string | null;
  parentCommentId?: string | null;
  commentAncestorIds?: string[];
  focusCommentInput?: boolean;
  deletedCommentMessage?: string | null;
}

export default function CommentModal({
  visible,
  onClose,
  post,
  currentUser,
  onCommentsCountChange,
  highlightCommentId,
  parentCommentId,
  commentAncestorIds,
  focusCommentInput,
  deletedCommentMessage,
}: CommentModalProps) {
  const { reportedCommentIds, markCommentReported } = useFeedStore();

  const [comments, setComments] = useState<PostComment[]>([]);
  const [loadingComments, setLoadingComments] = useState(false);
  const [newComment, setNewComment] = useState("");
  const [localCommentsCount, setLocalCommentsCount] = useState(post?.commentsCount ?? 0);
  const [submittingComment, setSubmittingComment] = useState(false);
  const [commentMediaUri, setCommentMediaUri] = useState<string | null>(null);
  const [commentMediaType, setCommentMediaType] = useState<"image" | "video" | null>(null);
  const [uploadingMedia, setUploadingMedia] = useState(false);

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
  const reportReasons = reportTargetType === "user" ? USER_REPORT_REASONS : COMMENT_REPORT_REASONS;
  const [highlightedCommentId, setHighlightedCommentId] = useState<string | null>(null);
  const [expandedComments, setExpandedComments] = useState<string[]>([]);

  const inputRef = useRef<TextInput>(null);
  const listRef = useRef<FlatList<PostComment> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rowLayoutsRef = useRef<Record<string, { y: number; height: number }>>({});
  const pendingScrollTargetRef = useRef<string | null>(null);
  const reportTargetRef = useRef<PostComment | null>(null);
  const highlightAnim = useRef(new Animated.Value(0)).current;
  const insets = useSafeAreaInsets();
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

  const resolveMentionUserId = useCallback((mentionToken: string) => {
    const displayName = mentionToken.replace(/^@/, "").replace(/_/g, " ");
    return mentionUserMap.get(normalizeDisplayName(displayName)) || null;
  }, [mentionUserMap]);

  const renderMentionedContent = useCallback((content: string) => {
    const match = content.match(/^(@[^\s]+)\s*(.*)$/);
    if (!match) return <Text style={styles.commentText}>{content}</Text>;

    const mentionToken = match[1];
    const rest = match[2] || "";
    const displayMention = mentionToken.replace(/_/g, " ");
    const targetUserId = resolveMentionUserId(mentionToken);

    return (
      <Text style={styles.commentText}>
        <Text
          style={styles.leadingMention}
          onPress={targetUserId ? () => navigateToProfile(navigation, targetUserId, useAuthStore.getState().user?.user_id) : undefined}
        >
          {displayMention}
        </Text>
        {rest ? ` ${rest}` : ""}
      </Text>
    );
  }, [navigation, resolveMentionUserId]);

  const startReply = (comment: PostComment) => {
    setReplyTo(comment);
    const mention = mentionFor(comment);
    setNewComment((prev) => (prev.trim().length > 0 ? prev : mention));
    setTimeout(() => inputRef.current?.focus(), 120);
  };

  const ensureReplyMention = useCallback((content: string, target: PostComment) => {
    const mention = mentionFor(target).trim();
    const trimmed = content.trim();
    if (trimmed.startsWith(mention)) return trimmed;
    const body = trimmed.replace(/^@\S+\s*/, "");
    return body ? `${mention} ${body}`.trim() : mention;
  }, []);

  const getThreadRootCommentId = useCallback((comment: PostComment) => {
    return comment.parentCommentId || comment.id;
  }, []);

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
    () => ({ comments, replies, editingComment, expandedReplies, expandedComments }),
    [comments, replies, editingComment, expandedReplies, expandedComments]
  );

  // Fetch comments when modal opens
  useEffect(() => {
    if (visible && post) {
      setLocalCommentsCount(post.commentsCount);
      setLoadingComments(true);
      feedApi.getComments(post.id)
        .then((data) => {
          const rows = data || [];
          setComments(rows);
          rows.forEach((c) => { if (c.isReportedByMe) markCommentReported(c.id); });
        })
        .catch(() => setComments([]))
        .finally(() => setLoadingComments(false));
    } else if (!visible) {
      // Reset when closed
      setComments([]);
      setReplyTo(null);
      setEditingComment(null);
      setExpandedReplies(new Set());
      setExpandedComments([]);
      setReplies({});
      setNewComment("");
      setHighlightedCommentId(null);
      rowLayoutsRef.current = {};
      pendingScrollTargetRef.current = null;
    }
  }, [visible, post]);

  useEffect(() => {
    if (!visible || !highlightCommentId) return;
    setHighlightedCommentId(highlightCommentId);
  }, [visible, highlightCommentId]);

  useEffect(() => {
    if (!visible || !post) return;
    const ids = [parentCommentId, ...(commentAncestorIds || [])]
      .filter((id): id is string => Boolean(id) && id !== highlightCommentId);
    if (ids.length === 0) return;
    setExpandedReplies((prev) => {
      const next = new Set(prev);
      ids.forEach((id) => next.add(id));
      return next;
    });
    setExpandedComments((prev) => Array.from(new Set([...prev, ...ids])));
  }, [visible, post, parentCommentId, commentAncestorIds, highlightCommentId]);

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
        useNativeDriver: false,
      }),
      Animated.timing(highlightAnim, {
        toValue: 0,
        duration: 1000,
        useNativeDriver: false,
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

  const scrollToComment = useCallback((targetId: string | null) => {
    if (!targetId) return;
    pendingScrollTargetRef.current = targetId;

    const tryScroll = () => {
      const exactLayout = rowLayoutsRef.current[targetId];
      if (exactLayout) {
        listRef.current?.scrollToOffset({ offset: Math.max(0, exactLayout.y - 140), animated: true });
        return true;
      }

      const index = comments.findIndex((comment) => comment.id === targetId);
      const topLevelTarget = commentAncestorIds?.[0] || parentCommentId || targetId;
      const topLevelIndex = comments.findIndex((comment) => comment.id === topLevelTarget);
      const targetIndex = index >= 0 ? index : topLevelIndex;
      if (targetIndex < 0) return false;

      try {
        listRef.current?.scrollToIndex({ index: targetIndex, animated: true, viewPosition: 0.5 });
        return true;
      } catch {
        const layout = rowLayoutsRef.current[targetId] || rowLayoutsRef.current[topLevelTarget];
        if (layout) {
          listRef.current?.scrollToOffset({ offset: Math.max(0, layout.y - 140), animated: true });
          return true;
        }
      }
      return false;
    };

    const timer = setTimeout(() => {
      if (tryScroll()) {
        pendingScrollTargetRef.current = null;
      }
    }, 180);

    return () => clearTimeout(timer);
  }, [comments, commentAncestorIds, parentCommentId]);

  useEffect(() => {
    if (!visible || loadingComments || !highlightedCommentId || comments.length === 0) return;
    return scrollToComment(highlightedCommentId);
  }, [visible, loadingComments, highlightedCommentId, comments, scrollToComment]);

  useEffect(() => {
    if (!visible || !focusCommentInput) return;
    const timer = setTimeout(() => inputRef.current?.focus(), 350);
    return () => clearTimeout(timer);
  }, [visible, focusCommentInput]);

  const loadReplies = useCallback(async (commentId: string) => {
    if (!post) return;
    setLoadingReplies((prev) => ({ ...prev, [commentId]: true }));
    try {
      const data = await feedApi.getReplies(post.id, commentId);
      data.forEach((r) => { if (r.isReportedByMe) markCommentReported(r.id); });
      setReplies((prev) => ({ ...prev, [commentId]: data || [] }));
      setExpandedReplies((prev) => new Set([...prev, commentId]));
      setExpandedComments((prev) => (prev.includes(commentId) ? prev : [...prev, commentId]));
      if (pendingScrollTargetRef.current) {
        setTimeout(() => scrollToComment(pendingScrollTargetRef.current), 50);
      }
    } catch {
      hainAlert("Error", "Could not load replies.");
    } finally {
      setLoadingReplies((prev) => ({ ...prev, [commentId]: false }));
    }
  }, [post, scrollToComment]);

  const toggleReplies = useCallback((commentId: string) => {
    if (expandedReplies.has(commentId)) {
      setExpandedReplies((prev) => {
        const next = new Set(prev);
        next.delete(commentId);
        return next;
      });
      setExpandedComments((prev) => prev.filter((id) => id !== commentId));
    } else {
      loadReplies(commentId);
    }
  }, [expandedReplies, loadReplies]);

  const pickCommentMedia = async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== "granted") {
      hainAlert("Permission required", "Please allow media access to attach images.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      allowsEditing: true,
      quality: 0.8,
    });
    if (!result.canceled && result.assets[0]) {
      setCommentMediaUri(result.assets[0].uri);
      setCommentMediaType("image");
    }
  };

  const submitComment = async () => {
    if ((!newComment.trim() && !commentMediaUri) || !post || submittingComment) return;
    const content = newComment.trim();
    const replyingTo = replyTo;
    const tempId = `temp-${Date.now()}`;
    if (!replyingTo) Keyboard.dismiss();
    setSubmittingComment(true);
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
          user: {
            id: currentUser?.user_id || currentUser?.id || "me",
            name: currentUser?.display_name || "Someone",
            avatar: currentUser?.profile_image_url || null,
            isFollowing: false,
            followStatus: "none",
            subscription_tier: currentUser?.subscription_tier || "free",
          },
        };
        setReplies((prev) => ({ ...prev, [threadRootId]: [...(prev[threadRootId] || []), optimisticReply] }));
        setExpandedReplies((prev) => new Set([...prev, threadRootId]));
        updateLoadedCommentById(threadRootId, (comment) => ({ ...comment, repliesCount: comment.repliesCount + 1 }));
        setReplyTo(null);
        setNewComment("");
        setCommentMediaUri(null);
        setCommentMediaType(null);
        let replyMediaUrl: string | null = null;
        if (commentMediaUri) {
          setUploadingMedia(true);
          try {
            const uploaded = await uploadApi.uploadImage(commentMediaUri);
            replyMediaUrl = uploaded.url;
          } finally {
            setUploadingMedia(false);
          }
        }
        const result = await feedApi.addReply(post.id, serverParentId, sendContent, replyMediaUrl, replyMediaUrl ? "image" : null);
        // If existing replies were already loaded, append; otherwise fetch all so we don't show a partial list
        const existingReplies = replies[threadRootId];
        if (existingReplies !== undefined) {
          setReplies((prev) => ({
            ...prev,
            [threadRootId]: (prev[threadRootId] || []).map((reply) => (reply.id === tempId ? result.reply : reply)),
          }));
        } else {
          // Replies weren't loaded yet — fetch them all (new reply is already in DB)
          const allReplies = await feedApi.getReplies(post.id, threadRootId);
          setReplies((prev) => ({ ...prev, [threadRootId]: allReplies }));
        }
        // Ensure replies are expanded
        setExpandedReplies((prev) => new Set([...prev, threadRootId]));
        // Update repliesCount on the direct parent comment wherever it is loaded
        updateLoadedCommentById(threadRootId, (comment) => ({ ...comment, repliesCount: result.repliesCount }));
        if (parentId !== threadRootId) {
          updateLoadedCommentById(parentId, (comment) => ({ ...comment, repliesCount: (result.parentRepliesCount ?? comment.repliesCount + 1) }));
        }
      } else {
        let uploadedMediaUrl: string | null = null;
        if (commentMediaUri) {
          setUploadingMedia(true);
          try {
            const uploaded = await uploadApi.uploadImage(commentMediaUri);
            uploadedMediaUrl = uploaded.url;
          } finally {
            setUploadingMedia(false);
          }
        }
        const result = await feedApi.addComment(post.id, content, uploadedMediaUrl, uploadedMediaUrl ? "image" : null);
        setComments((prev) => [...prev, result.comment]);
        setLocalCommentsCount(result.commentsCount);
        onCommentsCountChange?.(post.id, result.commentsCount);
        setCommentMediaUri(null);
        setCommentMediaType(null);
      }
      setNewComment("");
    } catch (err: any) {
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
        setReplyTo(replyingTo);
        setNewComment(content);
      }
      const isNetworkError = !err?.response;
      const msg = isNetworkError
        ? "The server is starting up. Please wait a moment and try again."
        : (err?.response?.data?.error || "Could not submit comment. Please try again.");
      hainAlert(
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
      hainAlert("Error", "Could not save edit.");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteComment = async (comment: PostComment) => {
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
              hainAlert("Error", "Could not delete comment.");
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
    const target = reportTargetRef.current;
    if (!post || !target || !reportReason) return;
    if (reportReason === "other" && !otherReasonText.trim()) return;

    const targetId   = target.id;
    const targetUser = target.user.id;
    const reason     = reportReason as ReportReason;
    const extraText  = reason === "other" ? otherReasonText.trim() : undefined;
    const isComment  = reportTargetType === "comment";

    // Optimistic: close immediately + mark cross-screen so all screens reflect it
    setShowReportModal(false);
    setReportReason("");
    setOtherReasonText("");
    setCommentOptions(null);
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
      // 409 = already reported — silently accept, UI already reflects it
      if (!msg.toLowerCase().includes("already reported")) {
        hainAlert("Error", msg || "Could not submit report.");
      }
    }
  };

  const isOwnComment = (comment: PostComment) => {
    const myId = currentUser?.user_id ?? currentUser?.id;
    return !!myId && myId === comment.user.id;
  };

  // Render a single comment or reply row
  const renderCommentRow = (item: PostComment, depth = 0) => {
    const isReply = depth > 0;
    const threadIndent = 0;
    const isEditing = editingComment?.id === item.id;
    const isHighlighted = highlightedCommentId === item.id;
    const highlightScale = highlightAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [1, 1.01],
    });
    const highlightOpacity = highlightAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.96, 1],
    });
    const highlightBg = highlightAnim.interpolate({
      inputRange: [0, 1],
      outputRange: ["rgba(255,255,255,0)", "rgba(254,243,199,0.98)"],
    });
    const rowContent = (
      <Animated.View
        style={[
          styles.commentRow,
          isReply && styles.replyRow,
          isHighlighted && { backgroundColor: highlightBg, borderRadius: 14 },
          isHighlighted && { transform: [{ scale: highlightScale }], opacity: highlightOpacity },
        ]}
        onLayout={(event) => {
          rowLayoutsRef.current[item.id] = {
            y: event.nativeEvent.layout.y,
            height: event.nativeEvent.layout.height,
          };
        }}
      >
        {isReply ? (
          <View style={{ flexDirection: "row", flex: 1, minWidth: 0 }}>
            <View style={styles.avatarColumn}>
              <TouchableOpacity onPress={() => navigateToProfile(navigation, item.user.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
                <View style={[styles.avatar, styles.replyAvatar]}>
                  {item.user.avatar ? (
                    <Image source={{ uri: item.user.avatar }} style={[styles.avatarImage, styles.replyAvatarImage]} />
                  ) : (
                    <Ionicons name="person" size={18} color="#9ca3af" />
                  )}
                </View>
              </TouchableOpacity>
            </View>
            <View style={styles.commentContent}>
          {renderCommentBody()}
        </View>
          </View>
        ) : (
          <>
            {/* Avatar column */}
            <View style={styles.avatarColumn}>
              <TouchableOpacity onPress={() => navigateToProfile(navigation, item.user.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.8}>
                <View style={styles.avatar}>
                  {item.user.avatar ? (
                    <Image source={{ uri: item.user.avatar }} style={styles.avatarImage} />
                  ) : (
                    <Ionicons name="person" size={22} color="#9ca3af" />
                  )}
                </View>
              </TouchableOpacity>
            </View>

            {/* Content area */}
            <View style={styles.commentContent}>
              {renderCommentBody()}
            </View>
          </>
        )}
      </Animated.View>
    );

    function renderCommentBody() {
      return (
        <>
          {/* Name row: name + verified | heart + count + dots */}
          <View style={styles.nameRow}>
            <View style={{ flexDirection: "row", alignItems: "center", flex: 1 }}>
              <TouchableOpacity onPress={() => navigateToProfile(navigation, item.user.id, useAuthStore.getState().user?.user_id)} activeOpacity={0.7}>
                <Text style={styles.nameText}>{item.user.name}</Text>
              </TouchableOpacity>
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
              {!!item.content && renderMentionedContent(item.content)}
              {item.mediaUrl && item.mediaType === "image" && (
                <Image
                  source={{ uri: item.mediaUrl }}
                  style={{ width: 200, height: 150, borderRadius: 10, marginTop: item.content ? 8 : 0 }}
                  resizeMode="cover"
                />
              )}
            </View>
          )}

          {/* Footer: date + Reply */}
          {!isEditing && (
            <View style={styles.commentFooter}>
              <Text style={styles.timeText}>{formatTimeAgo(item.createdAt)}</Text>
              <TouchableOpacity
                onPress={() => {
                  startReply(item);
                  setTimeout(() => inputRef.current?.focus(), 100);
                }}
                activeOpacity={0.6}
              >
                <Text style={styles.replyBtnText}>Reply</Text>
              </TouchableOpacity>
            </View>
          )}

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
              }}
            >
              {(replies[item.id] || []).map((reply) => (
                <View key={reply.id} style={{ marginTop: 2, minWidth: 0 }}>
                  {renderCommentRow(reply, depth + 1)}
                </View>
              ))}
            </View>
          )}
        </>
      );
    }

    if (!isReply) {
      return (
        <View
          key={item.id}
          style={styles.commentCard}
          onLayout={(event) => {
            rowLayoutsRef.current[item.id] = {
              y: event.nativeEvent.layout.y,
              height: event.nativeEvent.layout.height,
            };
          }}
        >
          {rowContent}
        </View>
      );
    }

    return rowContent;
  };

  const renderComment = ({ item }: { item: PostComment }) => renderCommentRow(item, 0);

  return (
    <>
      <SheetModal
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
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={onClose}
            />

            <SheetSlide style={styles.sheet}>
              {/* Handle */}
              <View style={[styles.handle, { marginTop: insets.top + 10 }]} />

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
                <>
                  {deletedCommentMessage ? (
                    <View style={{ marginHorizontal: 16, marginBottom: 8, padding: 14, borderRadius: 16, backgroundColor: "#fffbeb", borderWidth: 1, borderColor: "#fde68a", flexDirection: "row", alignItems: "center" }}>
                      <View style={{ width: 34, height: 34, borderRadius: 17, backgroundColor: "#fef3c7", alignItems: "center", justifyContent: "center", marginRight: 10 }}>
                        <Ionicons name="information-circle-outline" size={18} color="#ca8a04" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ fontSize: 14, fontWeight: "700", color: "#92400e" }}>Comment unavailable</Text>
                        <Text style={{ fontSize: 12.5, color: "#b45309", marginTop: 2, lineHeight: 17 }}>
                          {deletedCommentMessage}
                        </Text>
                      </View>
                    </View>
                  ) : null}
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
                    getItemLayout={(data, index) => {
                      const row = data?.[index];
                      const layout = row ? rowLayoutsRef.current[row.id] : null;
                      if (layout) return { length: layout.height, offset: layout.y, index };
                      return { length: 132, offset: 132 * index, index };
                    }}
                    onScrollToIndexFailed={({ index, averageItemLength }) => {
                      const row = comments[index];
                      const layout = row ? rowLayoutsRef.current[row.id] : null;
                      if (layout) {
                        listRef.current?.scrollToOffset({ offset: Math.max(0, layout.y - 140), animated: true });
                        return;
                      }
                      const delay = Math.max(50, Math.min(350, Math.floor(averageItemLength || 80)));
                      setTimeout(() => {
                        listRef.current?.scrollToIndex({ index, animated: true, viewPosition: 0.5 });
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
                </>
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

              {/* Media preview */}
              {commentMediaUri && (
                <View style={{ paddingHorizontal: 16, paddingTop: 8 }}>
                  <View style={{ position: "relative", width: 80, height: 80 }}>
                    <Image source={{ uri: commentMediaUri }} style={{ width: 80, height: 80, borderRadius: 10 }} />
                    <TouchableOpacity
                      onPress={() => { setCommentMediaUri(null); setCommentMediaType(null); }}
                      style={{ position: "absolute", top: -6, right: -6, width: 20, height: 20, borderRadius: 10, backgroundColor: "#374151", alignItems: "center", justifyContent: "center" }}
                    >
                      <Ionicons name="close" size={12} color="white" />
                    </TouchableOpacity>
                  </View>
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
                <TouchableOpacity onPress={pickCommentMedia} style={{ paddingHorizontal: 6 }}>
                  <Ionicons name="image-outline" size={22} color="#9ca3af" />
                </TouchableOpacity>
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
                  disabled={(!newComment.trim() && !commentMediaUri) || submittingComment || uploadingMedia}
                  style={[
                    styles.sendBtn,
                    { backgroundColor: (newComment.trim() || commentMediaUri) ? "#194132" : "#e5e7eb" },
                  ]}
                >
                  {submittingComment || uploadingMedia ? (
                    <ActivityIndicator size="small" color="white" />
                  ) : (
                    <Ionicons
                      name="send"
                      size={15}
                      color={(newComment.trim() || commentMediaUri) ? "white" : "#9ca3af"}
                    />
                  )}
                </TouchableOpacity>
              </View>
            </SheetSlide>
          </View>
        </KeyboardAvoidingView>
      </SheetModal>

      {/* Comment Options Bottom Sheet */}
      <SheetModal
        visible={!!commentOptions}
        animationType="slide"
        transparent
        onRequestClose={() => setCommentOptions(null)}
      >
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: "rgba(0,0,0,0.65)" }}
          activeOpacity={1}
          onPress={() => setCommentOptions(null)}
        >
          <SheetSlide style={styles.optionsSheet}>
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
                {commentOptions && reportedCommentIds.has(commentOptions.id) ? (
                  <View style={[styles.optionRow, { opacity: 0.45 }]}>
                    <View style={[styles.optionIcon, { backgroundColor: "#f3f4f6" }]}>
                      <Ionicons name="flag-outline" size={20} color="#9ca3af" />
                    </View>
                    <View>
                      <Text style={[styles.optionLabel, { color: "#9ca3af" }]}>Already Reported</Text>
                      <Text style={styles.optionDesc}>This comment is under review</Text>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={styles.optionRow}
                    onPress={() => {
                      if (!commentOptions) return;
                      reportTargetRef.current = commentOptions;
                      setReportTargetType("comment");
                      setReportReason("");
                      setOtherReasonText("");
                      setCommentOptions(null);
                      setTimeout(() => setShowReportModal(true), 300);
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
                )}
                <TouchableOpacity
                  style={styles.optionRow}
                  onPress={() => {
                    if (!commentOptions) return;
                    reportTargetRef.current = commentOptions;
                    setReportTargetType("user");
                    setReportReason("");
                    setOtherReasonText("");
                    setCommentOptions(null);
                    setTimeout(() => setShowReportModal(true), 300);
                  }}
                >
                  <View style={[styles.optionIcon, { backgroundColor: "#fff7ed" }]}>
                    <Ionicons name="person-remove-outline" size={20} color="#f97316" />
                  </View>
                  <View>
                    <Text style={styles.optionLabel}>Report User</Text>
                    <Text style={styles.optionDesc}>
                      Report {reportTargetRef.current?.user.name ?? commentOptions?.user.name} to our team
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
          </SheetSlide>
        </TouchableOpacity>
      </SheetModal>

      {/* Report Reason Screen (full screen) */}
      <SheetModal
        visible={showReportModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => { setShowReportModal(false); reportTargetRef.current = null; }}
      >
        <View style={[styles.reportModalOverlay, { paddingTop: insets.top }]}>
          <SheetSlide style={styles.reportSheet}>
            <View style={styles.reportHandle} />
            {/* Header */}
            <View style={styles.reportHeader}>
              <TouchableOpacity onPress={() => { setShowReportModal(false); reportTargetRef.current = null; }}>
                <Ionicons name="arrow-back" size={24} color="#374151" />
              </TouchableOpacity>
              <Text style={styles.reportTitle}>{reportTargetType === "user" ? "Report User" : "Report Comment"}</Text>
              <View style={{ width: 24 }} />
            </View>
            <Text style={styles.reportSubtitle}>Why are you reporting this {reportTargetType}?</Text>
            {/* Scrollable reasons */}
            <ScrollView style={{ flex: 1 }} showsVerticalScrollIndicator={false}>
              {reportReasons.map((reason) => (
                <TouchableOpacity
                  key={reason.key}
                  style={styles.reasonRow}
                  onPress={() => setReportReason(reason.key)}
                >
                  <View style={{ flex: 1, marginRight: 16 }}>
                    <Text style={styles.reasonLabel}>{reason.label}</Text>
                    {reason.sublabel ? (
                      <Text style={styles.reasonSublabel}>{reason.sublabel}</Text>
                    ) : null}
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
            <View style={[styles.submitReportWrapper, { paddingBottom: insets.bottom + 16 }]}>
              <TouchableOpacity
                style={[
                  styles.submitReportBtn,
                  (!reportReason || (reportReason === "other" && !otherReasonText.trim())) && styles.submitReportBtnDisabled,
                ]}
                onPress={handleReportComment}
                disabled={!reportReason || (reportReason === "other" && !otherReasonText.trim())}
              >
                <Text
                  style={[
                    styles.submitReportText,
                    (!reportReason || (reportReason === "other" && !otherReasonText.trim())) && { color: "#9ca3af" },
                  ]}
                >
                  Submit Report
                </Text>
              </TouchableOpacity>
            </View>
          </SheetSlide>
        </View>
      </SheetModal>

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
    minWidth: 0,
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
    flexShrink: 1,
    maxWidth: "100%",
  },
  commentText: {
    fontSize: 14,
    color: "#374151",
    lineHeight: 20,
  },
  leadingMention: {
    color: "#194132",
    fontWeight: "700",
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
  // Report modal (full screen)
  reportModalOverlay: {
    flex: 1,
    backgroundColor: "rgba(0,0,0,0.65)",
  },
  reportSheet: {
    flex: 1,
    backgroundColor: "white",
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    overflow: "hidden",
  },
  reportHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#e5e7eb",
    alignSelf: "center",
    marginTop: 12,
    marginBottom: 4,
  },
  reportHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: "#f3f4f6",
  },
  reportTitle: {
    fontSize: 16,
    fontWeight: "700",
    color: "#111827",
  },
  reportSubtitle: {
    fontSize: 13,
    color: "#6b7280",
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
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
    fontSize: 15,
    fontWeight: "700",
    color: "#111827",
  },
  reasonSublabel: {
    fontSize: 12,
    color: "#9ca3af",
    marginTop: 2,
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
    paddingHorizontal: 20,
    paddingTop: 16,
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
    backgroundColor: "rgba(0,0,0,0.65)",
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
