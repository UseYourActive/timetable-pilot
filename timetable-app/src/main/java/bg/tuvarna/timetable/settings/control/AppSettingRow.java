package bg.tuvarna.timetable.settings.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

/** One row of {@code app_setting}: a setting key and its value as text. Schema owned by Flyway. */
@Entity
@Table(name = "app_setting")
class AppSettingRow {

  @Id
  @Column(name = "setting_key", length = 100)
  String key;

  @Column(name = "value", nullable = false)
  String value;

  /** For Hibernate. */
  protected AppSettingRow() {}

  AppSettingRow(String key, String value) {
    this.key = key;
    this.value = value;
  }
}
