# Channel names become unique per organization, ignoring case (PCORE-121).
#
# Before the index can be added, existing names are brought in line with the
# model: whitespace is squished, and any name used more than once in an
# organization is kept by the oldest channel while the others get a numbered
# suffix ("Design" -> "Design (2)"). Nothing is deleted. DMs (nil name) and
# deleted channels are left alone, as the index ignores them.
#
# To count affected channels before deploying:
#   SELECT organization_id, lower(name), COUNT(*) FROM channels
#   WHERE name IS NOT NULL AND deleted_at IS NULL
#   GROUP BY organization_id, lower(name) HAVING COUNT(*) > 1;
class AddUniqueChannelNamePerOrganization < ActiveRecord::Migration[8.1]
  INDEX_NAME = "index_channels_on_organization_id_and_lower_name".freeze
  MAX_LENGTH = 100

  class MigrationChannel < ActiveRecord::Base
    self.table_name = "channels"
  end

  def up
    named = MigrationChannel.where.not(name: nil).where(deleted_at: nil)

    named.find_each do |channel|
      squished = channel.name.squish
      channel.update_columns(name: squished) if squished.present? && squished != channel.name
    end

    renamed = 0
    named.distinct.pluck(:organization_id).each do |organization_id|
      channels = named.where(organization_id: organization_id).order(:id).to_a
      taken = channels.map { |c| fold(c.name) }.to_set

      channels.group_by { |c| fold(c.name) }.each_value do |group|
        group.drop(1).each do |channel|
          new_name = next_free_name(channel.name, taken)
          taken << fold(new_name)
          say "Renaming channel #{channel.id} in organization #{organization_id}: #{channel.name.inspect} -> #{new_name.inspect}"
          channel.update_columns(name: new_name)
          renamed += 1
        end
      end
    end
    say "Renamed #{renamed} #{"duplicate channel name".pluralize(renamed)}"

    add_index :channels, "organization_id, lower(name)", unique: true, name: INDEX_NAME,
      where: "name IS NOT NULL AND deleted_at IS NULL"
  end

  # Renamed channels keep their new names: the old names were duplicates
  def down
    remove_index :channels, name: INDEX_NAME
  end

  private

  # Same folding as the index's lower(), which only changes ASCII letters in SQLite
  def fold(name)
    name.tr("A-Z", "a-z")
  end

  def next_free_name(name, taken)
    (2..).each do |n|
      suffix = " (#{n})"
      candidate = name[0, MAX_LENGTH - suffix.length].rstrip + suffix
      return candidate unless taken.include?(fold(candidate))
    end
  end
end
