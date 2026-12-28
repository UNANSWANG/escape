import { equipmentConfig, JsonEquipmentData } from './jsonEquipment';
import { itemConfig, JsonItemData } from './jsonItem';
import { roleSkinConfig } from './jsonRoleSkin';
import { weaponsConfig, JsonWeaponsData } from './jsonWeapons';
import { propsConfig, JsonPropsData } from './jsonProps';

/**
 * 根据 itemId 所属区间，从对应表中获取配置。
 * weapons: 0-100000
 * equipment: 100001-200000
 * item: 200001-300000
 * roleSkin: 300001-400000
 * props: 400001-500000
 */
export function getItemDataByItemId(itemId: number): any {
    if (!Number.isInteger(itemId)) return null;

    if (itemId >= 0 && itemId <= 100000) {
        return weaponsConfig.getDataByItemId(itemId);
    }

    if (itemId >= 100001 && itemId <= 200000) {
        return equipmentConfig.getDataByItemId(itemId);
    }

    if (itemId >= 200001 && itemId <= 300000) {
        return itemConfig.getDataByItemId(itemId);
    }

    if (itemId >= 300001 && itemId <= 400000) {
        return roleSkinConfig.getDataByItemId(itemId);
    }

    if (itemId >= 400001 && itemId <= 500000) {
        return propsConfig.getDataByItemId(itemId);
    }

    return null;
}
