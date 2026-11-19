# Closes polls whose duration has run out. Closing sets Poll#closed_at, posts
# a results message to the poll's channel and sends everyone there the final
# counts ("poll_update").
#
# PollsController#create schedules one run per poll at its closes_at. The
# recurring run (config/recurring.yml, no argument) sweeps every due poll, so
# a poll still closes if its scheduled run was lost.
#
# The results message is posted as the poll's creator, since there is no
# system user, and mentions them. MentionParserService skips self-mentions,
# so this doesn't notify the creator. It is unread for everyone else.
class ClosePollsJob < ApplicationJob
  queue_as :default

  discard_on ActiveJob::DeserializationError

  def perform(poll = nil)
    polls = poll ? Poll.due.where(id: poll.id) : Poll.due
    polls.includes(:options, message: [ :user, :channel ]).find_each do |due|
      close(due)
    rescue StandardError => e
      Rails.logger.error "[ClosePollsJob] Failed to close poll #{due.id}: #{e.message}"
      raise if poll
    end
  end

  private

  def close(poll)
    return unless poll.close!

    message = poll.message
    post_results(poll) unless message.deleted? || message.channel.deleted?
    # Already in a job, so no PollFanoutJob of its own
    PollBroadcastService.broadcast_now(poll.reload)
  end

  def post_results(poll)
    message = poll.message
    poster = message.user
    channel = message.channel

    results = MessageCreationService.create(
      params: { content: results_html(poll, poster) },
      user: poster,
      channel: channel,
      organization: channel.organization,
      # The results follow the poll even in a channel that became owners-only
      enforce_posting_restriction: false
    )
    return if results.persisted?

    # The creator left the channel, or it was archived, for instance. The
    # poll still closes.
    Rails.logger.info "[ClosePollsJob] No results message for poll #{poll.id}: #{results.errors.full_messages.to_sentence}"
  end

  def results_html(poll, poster)
    h = ->(text) { ERB::Util.html_escape(text) }
    total = poll.votes.count
    winners = poll.winning_options
    top = winners.any? ? poll.votes.where(poll_option: winners.first).count : 0

    outcome =
      if winners.empty?
        "No votes were cast."
      elsif winners.one?
        "Result: #{h.(winners.first.text)} with #{top} of #{pluralize(total, "vote")} (#{percent(top, total)}%)."
      else
        "Tie between #{winners.map { |o| h.(o.text) }.to_sentence(last_word_connector: " and ")} (#{pluralize(top, "vote")} each, #{total} in total)."
      end

    "<div>📊 Poll closed: #{h.(poll.question)}</div>" \
      "<div>Asked by #{mention_html(poster)} · #{outcome}</div>"
  end

  # Same markup the composer stores for an @mention
  def mention_html(user)
    span = %(<span class="mention">@#{ERB::Util.html_escape(user.name)}</span>)
    %(<action-text-attachment content-type="text/x-mention" content="#{ERB::Util.html_escape(span)}"></action-text-attachment>)
  end

  def pluralize(count, word)
    "#{count} #{count == 1 ? word : word.pluralize}"
  end

  def percent(part, total)
    total.zero? ? 0 : (part * 100.0 / total).round
  end
end
