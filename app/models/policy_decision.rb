# What MembershipPolicy and UploadPolicy answer: allowed or not, and when
# not, the reason people are shown (web, phone and API alike).
PolicyDecision = Data.define(:allowed, :reason) do
  def self.allow
    new(allowed: true, reason: nil)
  end

  def self.deny(reason)
    new(allowed: false, reason: reason.to_s)
  end

  # A host's policy may answer with a PolicyDecision (or anything with
  # allowed? and reason), or plainly true or false; false gets
  # +default_reason+.
  def self.wrap(answer, default_reason:)
    case answer
    when PolicyDecision then answer
    when true then allow
    when false, nil then deny(default_reason)
    else
      answer.allowed? ? allow : deny(answer.reason.presence || default_reason)
    end
  end

  def allowed?
    allowed
  end

  def denied?
    !allowed
  end
end
