import { appStyles } from '../theme/appStyles';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, spacing, borderRadius } from '../theme/tokens';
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
  if (!props.visible || !props.orderId) return null;
  return <RateOrderForm key={props.orderId} {...props} />;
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
    } catch (e: any) {
      setError(e?.message || 'Could not send your rating. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.header}>
            <View style={{ flex: 1 }}>
              <Text style={styles.title}>{existing ? 'Your rating' : 'Rate your order'}</Text>
              {(restaurantName || orderNumber) && (
                <Text style={styles.subtitle}>{[restaurantName, orderNumber ? `#${orderNumber}` : null].filter(Boolean).join(' · ')}</Text>
              )}
            </View>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={12}>
              <Ionicons name="close" size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
          ) : existing ? (
            <ScrollView contentContainerStyle={styles.body}>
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
            </ScrollView>
          ) : (
            <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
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
              <TouchableOpacity style={styles.reportToggle} onPress={() => setReporting((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: reporting }}>
                <Ionicons name={reporting ? 'checkbox' : 'square-outline'} size={20} color={colors.primary} />
                <Text style={styles.reportText}>Something went wrong with this order</Text>
              </TouchableOpacity>
              {reporting && (
                <View style={styles.chips}>
                  {FEEDBACK_ISSUES.map((i) => (
                    <TouchableOpacity
                      key={i.value}
                      style={[styles.chip, issue === i.value && styles.chipSelected]}
                      onPress={() => setIssue(i.value)}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: issue === i.value }}
                    >
                      <Text style={[styles.chipText, issue === i.value && styles.chipTextSelected]}>{issueLabel(i.value)}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {error ? <Text style={styles.error} accessibilityRole="alert">{error}</Text> : null}
              <TouchableOpacity
                style={[styles.submit, (food === 0 || submitting) && styles.submitDisabled]}
                disabled={food === 0 || submitting}
                onPress={submit}
                accessibilityRole="button"
              >
                {submitting ? <ActivityIndicator color="#FFFFFF" /> : <Text style={styles.submitText}>Submit</Text>}
              </TouchableOpacity>
              {food === 0 && <Text style={styles.hint}>{words.ratingHint}</Text>}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}

function Stars({ value, onChange, label }: { value: number; onChange?: (v: number) => void; label?: string }) {
  return (
    <View style={styles.stars} accessibilityLabel={label ? `${label}: ${value} of 5` : `${value} of 5 stars`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <TouchableOpacity key={n} disabled={!onChange} onPress={() => onChange?.(n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${n} star${n > 1 ? 's' : ''}`}>
          <Ionicons name={n <= value ? 'star' : 'star-outline'} size={32} color={n <= value ? '#F4B400' : colors.border} />
        </TouchableOpacity>
      ))}
    </View>
  );
}

const styles = appStyles({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  sheet: { backgroundColor: colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, maxHeight: '88%', paddingBottom: spacing.lg },
  header: { flexDirection: 'row', alignItems: 'flex-start', padding: spacing.lg, borderBottomWidth: 1, borderBottomColor: colors.borderLight },
  title: { fontSize: 20, fontWeight: '700', color: colors.textPrimary },
  subtitle: { fontSize: 13, color: colors.textSecondary, marginTop: 2 },
  body: { padding: spacing.lg, gap: spacing.sm },
  label: { fontSize: 14, fontWeight: '600', color: colors.textPrimary, marginTop: spacing.sm },
  stars: { flexDirection: 'row', gap: 6 },
  input: { minHeight: 80, borderWidth: 1, borderColor: colors.border, borderRadius: borderRadius.md, padding: spacing.md, fontSize: 15, color: colors.textPrimary, textAlignVertical: 'top', marginTop: spacing.sm },
  reportToggle: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.sm },
  reportText: { fontSize: 14, color: colors.textPrimary },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 13, color: colors.textPrimary },
  chipTextSelected: { color: '#FFFFFF', fontWeight: '600' },
  error: { color: colors.error, fontSize: 13 },
  submit: { backgroundColor: colors.primary, borderRadius: borderRadius.md, paddingVertical: 13, alignItems: 'center', marginTop: spacing.md },
  submitDisabled: { opacity: 0.5 },
  submitText: { color: '#FFFFFF', fontSize: 15, fontWeight: '700' },
  hint: { fontSize: 12, color: colors.textMuted, textAlign: 'center' },
  thanks: { fontSize: 14, color: colors.primary, fontWeight: '600' },
  comment: { fontSize: 14, color: colors.textSecondary, fontStyle: 'italic', marginTop: spacing.sm },
  issueBox: { backgroundColor: colors.surfaceMuted, borderRadius: borderRadius.md, padding: spacing.md, marginTop: spacing.md, gap: 4 },
  issueTitle: { fontSize: 14, fontWeight: '700', color: colors.textPrimary },
  issueText: { fontSize: 13, color: colors.textSecondary },
});
