# A user's own group of channels and DMs in the sidebar of one organization
# (PCORE-241). Nobody else sees it. Deleting it puts its channels back under
# Channels (and its DMs under Direct messages).
class SidebarSection < ApplicationRecord
  MAX_PER_ORGANIZATION = 50

  belongs_to :user
  belongs_to :organization
  has_many :channel_memberships, dependent: :nullify

  normalizes :name, with: ->(name) { name.strip }

  validates :name, presence: true, length: { maximum: 40 }
  validate :user_is_in_organization, on: :create
  validate :within_limit, on: :create

  scope :ordered, -> { order(:position, :id) }

  # New sections go last
  before_create { self.position = (siblings.maximum(:position) || -1) + 1 }

  # The other sections of the same user in the same organization
  def siblings
    SidebarSection.where(user_id: user_id, organization_id: organization_id).where.not(id: id)
  end

  # Moves it to index (0-based) among the user's sections and renumbers them
  def move_to!(index)
    ordered = siblings.ordered.to_a
    ordered.insert(index.to_i.clamp(0, ordered.size), self)
    transaction do
      ordered.each_with_index do |section, i|
        section.update_column(:position, i) unless section.position == i
      end
    end
    reload
  end

  private

  def user_is_in_organization
    return if user.nil? || organization.nil?
    # A bot's user is in no organization; it has sections in its bot's (PCORE-385)
    return if user.bot? && Bot.active.exists?(user: user, organization: organization)

    errors.add(:organization, "is not one of yours") unless user.organization_memberships.exists?(organization: organization)
  end

  def within_limit
    errors.add(:base, "You can have up to #{MAX_PER_ORGANIZATION} sections") if siblings.count >= MAX_PER_ORGANIZATION
  end
end
