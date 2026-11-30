import { _decorator, Color, Label, Node, Sprite, instantiate } from 'cc';
import { storePageBase } from './storePageBase';
import { commonConfig } from '../../json/jsonCommon';
import { itemConfig, JsonItemData } from '../../json/jsonItem';
import { equipmentConfig, JsonEquipmentData } from '../../json/jsonEquipment';
import { weaponsConfig, JsonWeaponsData } from '../../json/jsonWeapons';
import { ccTools } from '../../extention/generalTools';
import { imgPath, ItemPath } from '../../manager/pathConfig';
import { uiMgr } from '../../manager/UIManager';
import { QualityColorArr } from '../../manager/configData';
const { ccclass, property } = _decorator;

@ccclass('marketStorePage')
export class marketStorePage extends storePageBase {
    @property(Node)
    content: Node;

    async initData() {
        const configuredWeights = commonConfig.getValue('marketWeight');
        let tableWeights: unknown;
        try {
            tableWeights = typeof configuredWeights === 'string' ? JSON.parse(configuredWeights) : configuredWeights;
        } catch (error) {
            console.warn('黑市分类权重配置无效', error);
            return;
        }
        if (!Array.isArray(tableWeights) || tableWeights.length !== 3) {
            console.warn('黑市分类权重须按藏品、装备、武器配置三个权重');
            return;
        }

        const tables: (JsonItemData | JsonEquipmentData | JsonWeaponsData)[][] = [
            itemConfig.getAllData(),
            equipmentConfig.getAllData(),
            weaponsConfig.getAllData(),
        ].map(rows => rows.filter(row => row && Number.isFinite(Number(row.marketWeight)) && Number(row.marketWeight) > 0));
        const weights = tableWeights.map((weight, index) => {
            const value = Number(weight);
            return tables[index].length > 0 && Number.isFinite(value) && value > 0 ? value : 0;
        });
        if (!weights.some(weight => weight > 0)) {
            console.warn('黑市没有可抽取的商品');
            return;
        }

        const itemPrefab = await uiMgr.preLoadPrefab(ItemPath.storeMarketItem);
        if (!this.node.isValid || !this.content?.isValid) return;
        if (!itemPrefab) {
            console.warn(`加载黑市商品预制体失败: ${ItemPath.storeMarketItem}`);
            return;
        }

        const iconPaths = [imgPath.item, imgPath.equipIcon, imgPath.weaponIcon];
        ccTools.destroyAllChild(this.content);
        for (let index = 0; index < 8; index++) {
            const tableIndex = ccTools.getWeightedRandomIndex(weights);
            const rows = tables[tableIndex];
            const rowIndex = ccTools.getWeightedRandomIndex(rows.map(row => Number(row.marketWeight)));
            const item = rows[rowIndex];
            const itemNode = instantiate(itemPrefab);
            this.content.addChild(itemNode);

            const image = itemNode.getChildByName('img')?.getComponent(Sprite);
            if (image) {
                const isWeapon = tableIndex === 2;
                const scale = isWeapon ? 1.4 : 1.2;
                image.node.setScale(scale, scale, 1);
                image.node.angle = isWeapon ? -35 : 0;
                image.spriteFrame = null;
                ccTools.loadImg(image, iconPaths[tableIndex] + item.itemId);
            }
            const nameLab = itemNode.getChildByName('nameLab')?.getComponent(Label);
            if (nameLab) {
                nameLab.string = item.name ?? '';
                nameLab.color = new Color(QualityColorArr[item.quality] ?? '#FFFFFF');
            }
            const background = itemNode.getChildByName('bg')?.getComponent(Sprite);
            if (background) {
                ccTools.loadImg(background, imgPath.storeItemBg + item.quality);
            }
            const priceLab = itemNode.getChildByName('buyBtn')?.getChildByName('moneyLayout')
                ?.getChildByName('numLab')?.getComponent(Label);
            if (priceLab) {
                priceLab.string = ccTools.formatMonetaryNum(item.value ?? 0);
            }
        }
    }
}
