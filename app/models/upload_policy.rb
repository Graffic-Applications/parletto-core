# Whether a file may be uploaded to an organization: an extension point for
# hosts that limit uploads or storage (PCORE-703). Core always allows; a
# host plugs in its own rules from an initializer, without editing core files:
#
#   Rails.configuration.x.upload_policy = MyUploadPolicy
#
# The policy is a class or an instance that responds to
#   can_upload?(organization:, user:, byte_size:, content_type:, kind:)
# and answers a PolicyDecision, or true/false. A denial's reason is shown to
# the person as it is. Organization#stored_bytes is what the organization
# already stores. See docs/self-hosting.md.
#
# kind says where the file comes from (KINDS): a message attachment or image
# (:attachment, also a bot's), a voice clip (:voice_clip), the Files page
# (:file), another app's "Share to Parletto" (:share), a Slack import's files
# (:slack_import) or Active Storage's direct upload (:direct_upload, checked
# with the size and type the client declares). The composer says which of
# the first four it is, so a host can't rely on it to tell them apart.
# Profile photos, organization icons and custom emoji are not uploads here.
module UploadPolicy
  KINDS = %i[attachment voice_clip file share slack_import direct_upload].freeze
  DENIED_MESSAGE = "This organization can't store more files right now.".freeze

  # A denied upload: controllers show the reason (ErrorHandler, a 403 in
  # JSON with code "upload_policy").
  class Denied < StandardError
    CODE = "upload_policy".freeze

    def code
      CODE
    end
  end

  # Allows everything
  module Default
    def self.can_upload?(organization:, user:, byte_size:, content_type:, kind:)
      PolicyDecision.allow
    end
  end

  # An unset config.x key is an empty OrderedOptions, so blank
  def self.implementation
    Rails.configuration.x.upload_policy.presence || Default
  end

  def self.can_upload?(organization:, user:, byte_size:, content_type:, kind:)
    raise ArgumentError, "unknown upload kind #{kind.inspect}" unless KINDS.include?(kind)

    answer = implementation.can_upload?(organization: organization, user: user, byte_size: byte_size.to_i,
      content_type: content_type.to_s, kind: kind)
    PolicyDecision.wrap(answer, default_reason: DENIED_MESSAGE)
  end

  # Raises Denied with the policy's reason
  def self.check!(organization:, user:, byte_size:, content_type:, kind:)
    decision = can_upload?(organization: organization, user: user, byte_size: byte_size, content_type: content_type, kind: kind)
    raise Denied, decision.reason if decision.denied?
  end
end
