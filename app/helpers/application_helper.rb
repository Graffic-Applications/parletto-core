module ApplicationHelper
  def thread_unread_count(root_message)
    return 0 unless current_user
    tp = ThreadParticipation.find_by(user: current_user, root_message_id: root_message.id)
    tp&.unread_count.to_i
  end

  def thread_participation(root_message)
    return nil unless current_user
    ThreadParticipation.find_by(user: current_user, root_message_id: root_message.id)
  end

  def user_photo_url_for(user)
    return nil unless user&.photo&.attached?
    result = PresignedUrlService.generate_for_user_photo(user: user)
    result&.dig(:url)
  end

  def dm_display_name(channel)
    other_users = channel.users.where.not(id: current_user.id)
    return other_users.first&.name if other_users.size == 1
    other_users.limit(3).map(&:name).join(", ") + (other_users.count > 3 ? ", …" : "")
  end

  def dm_header_display(channel)
    other_users = channel.users.where.not(id: current_user.id).order(:name).to_a

    case other_users.size
    when 1
      other_users.first.name
    when 2
      "#{other_users.first.name} AND #{other_users.second.name}"
    else
      first_two = other_users.first(2)
      remaining_count = other_users.size - 2
      remaining_users = other_users.drop(2)
      remaining_names = remaining_users.map(&:name).join(", ")

      "#{first_two.first.name}, #{first_two.second.name}, and ".html_safe +
      content_tag(:span,
                   "(#{remaining_count} more people)",
                   class: "underline cursor-help",
                   data: {
                     controller: "global-tooltip",
                     global_tooltip_content_value: remaining_names,
                     global_tooltip_position_value: "bottom",
                     action: "mouseenter->global-tooltip#show mouseleave->global-tooltip#hide"
                   }
                  )
    end
  end

  def local_time_format(time, format = nil)
    return "" if time.nil?

    # Ensure timezone is set (fallback to UTC if not set)
    timezone = Time.zone || ActiveSupport::TimeZone["UTC"]

    # Convert to user's timezone explicitly
    local_time = time.in_time_zone(timezone)
    time_str = local_time.strftime("%-I:%M %p")

    # If a custom format is provided, use it
    if format
      return local_time.strftime(format)
    end

    # Otherwise, use smart date formatting
    today = timezone.now.to_date
    yesterday = today - 1.day
    time_date = local_time.to_date

    if time_date == today
      "today at #{time_str}"
    elsif time_date == yesterday
      "yesterday at #{time_str}"
    else
      "#{local_time.strftime("%b %d")} at #{time_str}"
    end
  end
end
