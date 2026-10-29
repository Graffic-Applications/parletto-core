# A word a user wants to hear about (PCORE-253): a message containing it, in
# a channel they're in, notifies them like an @mention (MentionParserService).
# Stored lowercase; matched case-insensitively as a whole word.
class NotificationKeyword < ApplicationRecord
  MAX_PER_USER = 20
  MAX_LENGTH = 40

  belongs_to :user

  normalizes :keyword, with: ->(keyword) { keyword.squish.downcase }

  validates :keyword, presence: true, length: { maximum: MAX_LENGTH }, uniqueness: { scope: :user_id }
  validate :within_limit, on: :create

  # Letters, digits and underscores make up a word, so "deploy" is not found
  # in "deploys" or "redeploy". Mirrors keywordHighlight.ts.
  WORD_CHAR = "[\\p{L}\\p{N}_]".freeze

  def self.pattern_for(keywords)
    alternatives = keywords.map { |keyword| Regexp.escape(keyword) }.join("|")
    /(?<!#{WORD_CHAR})(?:#{alternatives})(?!#{WORD_CHAR})/i
  end

  # The ids among +user_ids+ with a keyword in +text+
  def self.matching_user_ids(text, user_ids)
    return [] if text.blank? || user_ids.empty?

    where(user_id: user_ids).pluck(:user_id, :keyword).group_by(&:first).filter_map do |user_id, rows|
      user_id if text.match?(pattern_for(rows.map(&:last)))
    end
  end

  private

  def within_limit
    return if user.nil? || user.notification_keywords.where.not(id: id).count < MAX_PER_USER

    errors.add(:base, "You can have up to #{MAX_PER_USER} keywords")
  end
end
