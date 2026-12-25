# "A newer Parletto is out" for server admins (ServerAdmin), shown at the top
# of organization settings and carried in the organization JSON as
# update_available. The latest release comes from Parletto::Doctor's
# latest_release_tag, kept in Rails.cache for a day under its own key (a
# failure too, so a private repository or an offline server asks once a day).
# A request only reads that cache: on a miss it enqueues UpdateCheckJob, which
# asks GitHub, so no page load waits on GitHub and the browser never asks it.
#
# Off with PARLETTO_UPDATE_CHECK=0 (air-gapped installs), or for a host that
# deploys every release itself with
#   Rails.application.config.x.update_notice = false
module UpdateNotice
  CACHE_KEY = "parletto/update_notice/latest_release".freeze
  TTL = 1.day
  # Set while an UpdateCheckJob is waiting, so page loads don't queue more
  PENDING_KEY = "parletto/update_notice/pending".freeze
  PENDING_TTL = 1.hour
  RELEASES_URL = "https://github.com/Graffic-Applications/parletto-core/releases/tag/".freeze
  UPGRADE_URL = "https://parletto.com/docs/self-hosting/upgrading/".freeze

  # An unset config.x key is an empty OrderedOptions, so only an explicit
  # false turns it off
  def self.enabled?(env: ENV)
    Rails.configuration.x.update_notice != false && !Parletto::Doctor.update_check_disabled?(env)
  end

  # { version:, release_url:, upgrade_url: } when the latest release is newer
  # than this one, else nil. Callers check ServerAdmin first.
  def self.available(env: ENV, cache: Rails.cache)
    return unless enabled?(env: env)

    cached = cache.read(CACHE_KEY)
    unless cached.is_a?(Hash)
      unless cache.read(PENDING_KEY)
        cache.write(PENDING_KEY, true, expires_in: PENDING_TTL)
        UpdateCheckJob.perform_later
      end
      return
    end

    tag = cached["tag"].to_s
    version = tag[Parletto::Doctor::RELEASE_TAG, 1]
    return unless version && Gem::Version.new(version) > Gem::Version.new(Parletto::VERSION)

    { version: version, release_url: RELEASES_URL + tag, upgrade_url: UPGRADE_URL }
  end

  # Asks GitHub, unless the cache already has an answer younger than a day
  def self.check(cache: Rails.cache)
    Parletto::Doctor.new(cache: cache).latest_release_tag(cache_key: CACHE_KEY, ttl: TTL, error_ttl: TTL)
  rescue Parletto::Doctor::UpdateCheckError
    nil
  ensure
    cache.delete(PENDING_KEY)
  end
end
