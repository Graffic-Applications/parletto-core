class UnreadCountService
  def self.increment_for_channel(channel, except:)
    new(channel: channel, except: except).increment
  end

  def initialize(channel:, except:)
    @channel = channel
    @except = except
  end

  def increment
    # Increment unread count for all channel memberships except the specified user
    ChannelMembership.where(channel: @channel)
                     .where.not(user: @except)
                     .update_all("unread_count = unread_count + 1")
  end
end
