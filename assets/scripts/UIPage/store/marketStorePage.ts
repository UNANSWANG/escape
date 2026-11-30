import { _decorator, Color, Label, Layout, Node, Sprite, UITransform, instantiate } from 'cc';
import { storePageBase } from './storePageBase';
import { commonConfig } from '../../json/jsonCommon';
import { itemConfig, JsonItemData } from '../../json/jsonItem';
import { equipmentConfig, JsonEquipmentData } from '../../json/jsonEquipment';
import { weaponsConfig, JsonWeaponsData } from '../../json/jsonWeapons';
import { ccTools } from '../../extention/generalTools';
import { imgPath, ItemPath } from '../../manager/pathConfig';
import { uiMgr } from '../../manager/UIManager';
import { MonetaryType, QualityColorArr } from '../../manager/configData';
const { ccclass, property } = _decorator;

@ccclass('marketStorePage')
export class marketStorePage extends storePageBase {
    @property(Node)
    content: Node;

    @property(Node)
    remainNode: Node;

    /**连续未出现最低折扣的刷新次数 */
    private noLowestDiscountCount = 0;
    private nextRefreshTime = 0;
    private refreshTask: Promise<void> = null;

    protected onLoad() {
        this.remainNode = this.remainNode ?? this.node.getChildByName('remainNode');
    }

    protected onEnable() {
        this.updateRemainTime();
        this.schedule(this.updateRemainTime, 1);
    }

    protected onDisable() {
        this.unschedule(this.updateRemainTime);
    }

    initData(): Promise<void> {
        if (!this.refreshTask) {
            this.refreshTask = this.initMarketItems().then(() => {
                this.refreshTask = null;
            }, error => {
                this.refreshTask = null;
                throw error;
            });
        }
        return this.refreshTask;
    }

    private async initMarketItems() {
        let tableWeights: number[];
        try {
            tableWeights = JSON.parse(commonConfig.getValue('marketWeight'));
        } catch (error) {
            console.warn('黑市分类权重配置无效', error);
            return;
        }
        const tables: (JsonItemData | JsonEquipmentData | JsonWeaponsData)[][] = [
            itemConfig.getAllData(),
            equipmentConfig.getAllData(),
            weaponsConfig.getAllData(),
        ].map(rows => rows.filter(row => row.marketWeight > 0));
        const weights = tableWeights.map((weight, index) => tables[index].length > 0 ? weight : 0);
        const itemWeights = tables.map(rows => rows.map(row => row.marketWeight));
        if (!weights.some(weight => weight > 0)) {
            console.warn('黑市没有可抽取的商品');
            return;
        }

        let discountEntries: [number, number][] = [[1, 1]];
        try {
            discountEntries = JSON.parse(commonConfig.getValue('discountWeight'));
        } catch (error) {
            console.warn('黑市折扣权重配置无效，使用原价', error);
        }
        const middleDiscountCount = Math.max(0, discountEntries.length - 2);

        const itemPrefab = await uiMgr.preLoadPrefab(ItemPath.storeMarketItem);
        if (!this.node.isValid || !this.content?.isValid) return;
        if (!itemPrefab) {
            console.warn(`加载黑市商品预制体失败: ${ItemPath.storeMarketItem}`);
            return;
        }

        const iconPaths = [imgPath.item, imgPath.equipIcon, imgPath.weaponIcon];
        const discountOutlineColors = ['#D33827', '#C924D3', '#267600'];
        const discountIndexes = this.getDiscountIndexes(discountEntries);
        ccTools.destroyAllChild(this.content);
        for (let index = 0; index < 8; index++) {
            const tableIndex = ccTools.getWeightedRandomIndex(weights);
            const rows = tables[tableIndex];
            const rowIndex = ccTools.getWeightedRandomIndex(itemWeights[tableIndex]);
            const item = rows[rowIndex];
            const discountIndex = discountIndexes[index];
            const discount = discountEntries[discountIndex][0];
            const itemNode = instantiate(itemPrefab);
            this.content.addChild(itemNode);

            const discountNode = itemNode.getChildByName('discount');
            if (discountNode) {
                discountNode.active = discount !== 1;
                if (discountNode.active) {
                    const imageIndex = discountIndex === 0 ? 0
                        : discountIndex <= Math.ceil(middleDiscountCount / 2) ? 1 : 2;
                    const discountImage = discountNode.getComponent(Sprite);
                    if (discountImage) {
                        discountImage.spriteFrame = null;
                        ccTools.loadImg(discountImage, imgPath.discount + imageIndex);
                    }
                    const discountLab = discountNode.getChildByName('numLab')?.getComponent(Label);
                    if (discountLab) {
                        discountLab.string = `${Number((discount * 10).toFixed(2))}折`;
                        discountLab.enableOutline = true;
                        discountLab.outlineColor = new Color(discountOutlineColors[imageIndex]);
                    }
                }
            }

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
            const moneyLayout = itemNode.getChildByName('moneyLayout');
            const priceLab = moneyLayout?.getChildByName('numLab')?.getComponent(Label);
            if (moneyLayout) {
                moneyLayout.active = true;
                const scale = discount !== 1 ? 0.8 : 1;
                moneyLayout.setScale(scale, scale, 1);
            }
            if (priceLab) {
                priceLab.string = ccTools.formatMonetaryNum(item.value ?? 0);
            }
            const moneyLayout2 = itemNode.getChildByName('moneyLayout2');
            if (moneyLayout2) {
                moneyLayout2.active = discount !== 1;
                const discountPriceLab = moneyLayout2.getChildByName('numLab')?.getComponent(Label);
                if (discountPriceLab) {
                    discountPriceLab.string = ccTools.formatMonetaryNum(Math.floor((item.value ?? 0) * discount));
                }
            }
            const currencyType = 'currencyType' in item ? item.currencyType : MonetaryType.silver;
            const moneyIconPath = currencyType === MonetaryType.gold ? imgPath.gold : imgPath.money;
            for (const layout of [moneyLayout, moneyLayout2]) {
                const moneyImg = layout?.getChildByName('img')?.getComponent(Sprite);
                if (moneyImg) {
                    moneyImg.spriteFrame = null;
                    ccTools.loadImg(moneyImg, moneyIconPath).then(() => {
                        if (this.isValid && itemNode.isValid) this.refreshPage();
                    });
                }
            }
            const line = itemNode.getChildByName('line');
            if (line) {
                line.active = discount !== 1;
            }
        }
        this.nextRefreshTime = this.getNextRefreshTime(Date.now());
        this.updateRemainTime();
        this.refreshPage();
    }

    /**下一个本地时间0点或12点 */
    private getNextRefreshTime(now: number) {
        const nextTime = new Date(now);
        if (nextTime.getHours() < 12) {
            nextTime.setHours(12, 0, 0, 0);
        } else {
            nextTime.setDate(nextTime.getDate() + 1);
            nextTime.setHours(0, 0, 0, 0);
        }
        return nextTime.getTime();
    }

    /**更新倒计时，跨过刷新时间后补刷新一次 */
    private updateRemainTime() {
        if (!this.nextRefreshTime) return;
        const now = Date.now();
        const remainTime = Math.max(0, Math.ceil((this.nextRefreshTime - now) / 1000));
        const hours = String(Math.floor(remainTime / 3600)).padStart(2, '0');
        const minutes = String(Math.floor(remainTime % 3600 / 60)).padStart(2, '0');
        const seconds = String(remainTime % 60).padStart(2, '0');
        const remainLab = this.remainNode?.getChildByName('remainTime')?.getComponent(Label);
        if (remainLab) {
            remainLab.string = `剩余刷新时间：${hours}:${minutes}:${seconds}`;
        }
        if (now >= this.nextRefreshTime && !this.refreshTask) {
            this.initData().catch(error => console.warn('黑市定时刷新失败', error));
        }
    }

    /**生成本次折扣，连续刷新保底优先于单次刷新保底 */
    private getDiscountIndexes(discountEntries: [number, number][]) {
        const weights = discountEntries.map(entry => entry[1]);
        const discountIndexes: number[] = [];
        if (this.noLowestDiscountCount >= 2) {
            const positions = [0, 1, 2, 3, 4, 5, 6, 7];
            for (let i = 0; i < 2; i++) {
                const position = positions.splice(Math.floor(Math.random() * positions.length), 1)[0];
                discountIndexes[position] = 0;
            }
            for (let i = 0; i < 8; i++) {
                if (discountIndexes[i] === undefined) {
                    discountIndexes[i] = ccTools.getWeightedRandomIndex(weights);
                }
            }
        } else {
            for (let i = 0; i < 4; i++) {
                discountIndexes[i] = ccTools.getWeightedRandomIndex(weights);
            }
            const guaranteeWeights = weights.slice(0, -2);
            if (discountIndexes.every(index => index >= discountEntries.length - 2)
                && guaranteeWeights.some(weight => weight > 0)) {
                const positions = [4, 5, 6, 7];
                for (let i = 0; i < 2; i++) {
                    const position = positions.splice(Math.floor(Math.random() * positions.length), 1)[0];
                    discountIndexes[position] = ccTools.getWeightedRandomIndex(guaranteeWeights);
                }
            }
            for (let i = 4; i < 8; i++) {
                if (discountIndexes[i] === undefined) {
                    discountIndexes[i] = ccTools.getWeightedRandomIndex(weights);
                }
            }
        }
        this.noLowestDiscountCount = discountIndexes.includes(0) ? 0 : this.noLowestDiscountCount + 1;
        return discountIndexes;
    }

    /**页面显示后刷新价格布局 */
    refreshPage() {
        this.unschedule(this.refreshPriceLayout);
        this.scheduleOnce(this.refreshPriceLayout, 0);
    }

    /**先刷新文字和布局，再同步划线长度 */
    private refreshPriceLayout() {
        for (const itemNode of this.content.children) {
            const moneyLayout = itemNode.getChildByName('moneyLayout');
            const line = itemNode.getChildByName('line');
            if (!moneyLayout || !line?.active) continue;
            moneyLayout.getChildByName('numLab')?.getComponent(Label)?.updateRenderData(true);
            moneyLayout.getComponent(Layout)?.updateLayout(true);
            line.getComponent(UITransform).width = moneyLayout.getComponent(UITransform).width * moneyLayout.scale.x + 5;
        }
    }
}
