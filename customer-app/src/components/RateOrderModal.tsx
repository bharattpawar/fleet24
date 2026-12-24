import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
import { motion, useReducedMotion } from '../theme/motion';
import { select, success, warn } from '../utils/haptics';
import { Button } from './Button';
import { BottomSheet } from './ui/BottomSheet';
import { orderWording, type OrderVertical } from '../utils/orderWording';
import { FEEDBACK_ISSUES, FeedbackIssue, OrderFeedback, getOrderFeedback, submitOrderFeedback } from '../api/feedback';

interface Props {
  visible: boolean;
  orderId: string | null;
  orderNumber?: string;
  restaurantName?: string;
  vertical?: OrderVertical;
  onClose: () => void;
}

/** Rate a delivered order (food + delivery) and optionally report a problem to Fleet24 support. */
export function RateOrderModal(props: Props) {
  // Keeps the last order while the sheet slides away.
  const [last, setLast] = useState<Props | null>(null);
  const open = props.visible && !!props.orderId;
  if (open && last?.orderId !== props.orderId) setLast(props);
  const shown = open ? props : last;
  return shown ? <RateOrderForm key={shown.orderId} {...shown} visible={open} onClose={props.onClose} /> : null;
}

function RateOrderForm({ visible, orderId, orderNumber, restaurantName, vertical, onClose }: Props) {
  const words = orderWording(vertical);
  const issueLabel = (issueType: FeedbackIssue) => issueType === 'food_quality' ? words.quality : FEEDBACK_ISSUES.find((i) => i.value === issueType)?.label;
  const [loading, setLoading] = useState(true);
  const [existing, setExisting] = useState<OrderFeedback | null>(null);
  const [food, setFood] = useState(0);
  const [delivery, setDelivery] = useState(0);
  const [comment, setComment] = useState('');
  const [reporting, setReporting] = useState(false);
  const [issue, setIssue] = useState<FeedbackIssue | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    if (!visible || !orderId) return;
    let active = true;
    getOrderFeedback(orderId)
      .then(value => { if (active) setExisting(value); })
      .catch(() => { if (active) setExisting(null); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [visible, orderId]);

  const submit = async () => {
    if (!orderId || food === 0) return;
    if (reporting && !issue) {
      setError('Choose what went wrong.');
      warn();
      return;
    }
    setSubmitting(true);
    setError('');
    try {
      const saved = await submitOrderFeedback(orderId, {
        foodRating: food,
        deliveryRating: delivery || undefined,
        comment: comment.trim() || undefined,
        issueType: reporting && issue ? issue : undefined,
      });
      setExisting(saved);
      setDone(true);
      success();
    } catch (e: any) {
      setError(e?.message || 'Could not send your rating. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      title={existing ? 'Your rating' : 'Rate your order'}
      onClose={onClose}
      footer={!loading && !existing ? <Button title="Submit" onPress={submit} loading={submitting} disabled={food === 0} /> : undefined}
    >
          {(restaurantName || orderNumber) && (
            <Text style={styles.subtitle}>{[restaurantName, orderNumber ? `#${orderNumber}` : null].filter(Boolean).join(' · ')}</Text>
          )}
          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
          ) : existing ? (
            <View style={styles.body}>
              {done && <Text style={styles.thanks}>Thanks! Your feedback helps us improve.</Text>}
              <Text style={styles.label}>{words.rated}</Text>
              <Stars value={existing.foodRating} />
              {existing.deliveryRating !== null && (
                <>
                  <Text style={styles.label}>Delivery</Text>
                  <Stars value={existing.deliveryRating} />
                </>
              )}
              {existing.comment ? <Text style={styles.comment}>“{existing.comment}”</Text> : null}
              {existing.issueType && (
                <View style={styles.issueBox}>
                  <Text style={styles.issueTitle}>
                    {existing.issueStatus === 'resolved' ? 'Problem resolved' : 'Problem reported · our team will contact you'}
                  </Text>
                  <Text style={styles.issueText}>{issueLabel(existing.issueType)}</Text>
                  {existing.resolutionNote ? <Text style={styles.issueText}>{existing.resolutionNote}</Text> : null}
                </View>
              )}
            </View>
          ) : (
            <View style={styles.body}>
              <Text style={styles.label}>{words.ratingQuestion}</Text>
              <Stars value={food} onChange={setFood} label={words.ratingLabel} />
              <Text style={styles.label}>How was the delivery?</Text>
              <Stars value={delivery} onChange={setDelivery} label="Delivery rating" />
              <TextInput
                style={styles.input}
                placeholder="Tell us more (optional)"
                placeholderTextColor={colors.textMuted}
                value={comment}
                onChangeText={setComment}
                maxLength={1000}
                multiline
              />
              <TouchableOpacity style={styles.reportToggle} onPress={() => { select(); setReporting((v) => !v); }} accessibilityRole="checkbox" accessibilityState={{ checked: reporting }}>
                <Ionicons name={reporting ? 'checkbox' : 'square-outline'} size={20} color={colors.primary} />
                <Text style={styles.reportText}>Something went wrong with this order</Text>
              </TouchableOpacity>
              {reporting && (
                <View style={styles.chips}>
                  {FEEDBACK_ISSUES.map((i) => (
                    <TouchableOpacity
                      key={i.value}
                      style={[styles.chip, issue === i.value && styles.chipSelected]}
                      onPress={() => { select(); setIssue(i.value); }}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: issue === i.value }}
                    >
                      <Text style={[styles.chipText, issue === i.value && styles.chipTextSelected]}>{issueLabel(i.value)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              {food === 0 && <Text style={styles.hint}>{words.ratingHint}</Text>}
            </View>
          )}
    </BottomSheet>
  );
}

/** Stars fill one after another up to the one that was tapped. */
function Stars({ value, onChange, label }: { value: number; onChange?: (v: number) => void; label?: string }) {
  return (
    <View style={styles.stars} accessibilityLabel={label ? `${label}: ${value} of 5` : `${value} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <TouchableOpacity key={n} style={styles.star} disabled={!onChange} onPress={() => { select(); onChange?.(n); }} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
          <Ionicons name="star-outline" size={32} color={colors.controlBorder} />
          <StarFill on={n <= value} delay={onChange ? (n - 1) * motion.stagger.step : 0} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

function StarFill({ on, delay }: { on: boolean; delay: number }) {
  const reduced = useReducedMotion();
  const [fill] = useState(() => new Animated.Value(on ? 1 : 0));
  useEffect(() => {
    const animation = Animated.timing(fill, { toValue: on ? 1 : 0, duration: motion.duration.micro, delay: on && !reduced ? delay : 0, easing: motion.easing.out, useNativeDriver: motion.native });
    animation.start();
    return () => animation.stop();
  }, [delay, fill, on, reduced]);
  return <Animated.View style={[styles.starFill, { opacity: fill }]}><Ionicons name="star" size={32} color={RATING} /></Animated.View>;
}

const RATING = '#F4B400';

const styles = appStyles({
  subtitle: { fontSize: 12, lineHeight: 17, color: colors.textSecondary },
  body: { gap: spacing.sm, paddingBottom: spacing.md },
  label: { fontSize: 14, lineHeight: 20, fontWeight: '600', color: colors.textPrimary, marginTop: spacing.sm },
  stars: { flexDirection: 'row', marginLeft: -6 },
  star: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  starFill: { position: 'absolute' },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.controlBorder, borderRadius: borderRadius.md, padding: spacing.md, fontSize: 14, lineHeight: 20, color: colors.textPrimary, textAlignVertical: 'top', marginTop: spacing.sm },
  reportToggle: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
  reportText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.lg, borderRadius: borderRadius.full, borderWidth: 1, borderColor: colors.controlBorder, backgroundColor: colors.surface },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 14, lineHeight: 20, color: colors.textPrimary },
  chipTextSelected: { color: colors.surface, fontWeight: '600' },
  error: { color: colors.error, fontSize: 12, lineHeight: 17 },
  hint: { fontSize: 12, lineHeight: 17, color: colors.textSecondary, textAlign: 'center' },
  thanks: { fontSize: 14, lineHeight: 20, color: colors.primary, fontWeight: '600' },
  comment: { fontSize: 14, lineHeight: 20, color: colors.textSecondary, marginTop: spacing.sm },
  issueBox: { backgroundColor: colors.surfaceMuted, borderRadius: borderRadius.md, padding: spacing.md, marginTop: spacing.md, gap: spacing.xs },
  issueTitle: { fontSize: 14, lineHeight: 20, fontWeight: '700', color: colors.textPrimary },
  issueText: { fontSize: 12, lineHeight: 17, color: colors.textPrimary },
});
