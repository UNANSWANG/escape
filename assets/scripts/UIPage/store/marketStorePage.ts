import { _decorator, Color, Label, Layout, Node, Sprite, UITransform, instantiate } from 'cc';
import { storePageBase } from './storePageBase';
import { commonConfig } from '../../json/jsonCommon';
import { itemConfig, JsonItemData } from '../../json/jsonItem';
import { equipmentConfig, JsonEquipmentData } from '../../json/jsonEquipment';
import { weaponsConfig, JsonWeaponsData } from '../../json/jsonWeapons';
import { ccTools } from '../../extention/generalTools';
import { imgPath, ItemPath, UIPath } from '../../manager/pathConfig';
import { uiMgr } from '../../manager/UIManager';
import { MonetaryType, QualityColorArr, SaveKey } from '../../manager/configData';
import { ccStorageTools } from '../../extention/storageTools';
import { zoomButton } from '../../extention/zoomButton';
import { pData } from '../../manager/playerData';
const { ccclass, property } = _decorator;

interface MarketItemData {
    itemId: number;
    discount: number;
    buyCount: number;
}

interface MarketStoreData {
    items: MarketItemData[];
    /**连续未出现最低折扣的刷新次数 */
    noLowestDiscountCount: number;
    /**本批商品到期时刻，用于离线后补刷新；倒计时不存储。 */
    expiresAt: number;
}

@ccclass('marketStorePage')
export class marketStorePage extends storePageBase {
    @property(Node)
    content: Node;

    @property(Node)
    remainNode: Node;

    private nextRefreshTime = 0;
    private refreshTask: Promise<void> = null;
    private displayedData: MarketStoreData = null;
    private purchasing = false;

    protected onLoad() {
        this.remainNode = this.remainNode ?? this.node.getChildByName('remainNode');
    }

    protected onEnable() {
        this.initData().catch(error => console.warn('黑市数据恢复失败', error));
        this.schedule(this.updateRemainTime, 1);
    }

    protected onDisable() {
        this.unschedule(this.updateRemainTime);
    }

    initData(): Promise<void> {
        return this.loadMarketItems(false);
    }

    /**广告完成后的主动刷新，同样保存到云端。 */
    async refreshItems(): Promise<void> {
        if (this.refreshTask) await this.refreshTask;
        return this.loadMarketItems(true);
    }

    private loadMarketItems(forceRefresh: boolean): Promise<void> {
        if (!this.refreshTask) {
            this.refreshTask = this.initMarketItems(forceRefresh).then(() => {
                this.refreshTask = null;
            }, error => {
                this.refreshTask = null;
                throw error;
            });
        }
        return this.refreshTask;
    }

    private createMarketData(previousData: MarketStoreData, now: number): MarketStoreData | null {
        let tableWeights: number[];
        try {
            tableWeights = JSON.parse(commonConfig.getValue('marketWeight'));
        } catch (error) {
            console.warn('黑市分类权重配置无效', error);
            return null;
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
            return null;
        }

        const discountEntries = this.getDiscountEntries();
        const noLowestDiscountCount = previousData?.noLowestDiscountCount ?? 0;
        const discountIndexes = this.getDiscountIndexes(discountEntries, noLowestDiscountCount);
        const items: MarketItemData[] = [];
        for (let index = 0; index < 8; index++) {
            const tableIndex = ccTools.getWeightedRandomIndex(weights);
            const rowIndex = ccTools.getWeightedRandomIndex(itemWeights[tableIndex]);
            const item = tables[tableIndex][rowIndex];
            const discountIndex = discountIndexes[index];
            items.push({
                itemId: item.itemId,
                discount: discountEntries[discountIndex][0],
                buyCount: 0,
            });
        }
        return {
            items,
            noLowestDiscountCount: discountIndexes.includes(0) ? 0 : noLowestDiscountCount + 1,
            expiresAt: this.getNextRefreshTime(now),
        };
    }

    private async initMarketItems(forceRefresh: boolean) {
        const itemPrefab = await uiMgr.preLoadPrefab(ItemPath.storeMarketItem);
        if (!this.node.isValid || !this.content?.isValid) return;
        if (!itemPrefab) {
            console.warn(`加载黑市商品预制体失败: ${ItemPath.storeMarketItem}`);
            return;
        }

        const now = Date.now();
        let data = ccStorageTools.getData(SaveKey.marketStore) as MarketStoreData | null;
        if (forceRefresh || !data || now >= data.expiresAt) {
            data = this.createMarketData(data, now);
            if (!data) return;
            ccStorageTools.setData(SaveKey.marketStore, data);
        }
        this.nextRefreshTime = data.expiresAt;
        if (this.displayedData === data) {
            this.updateRemainTime();
            this.refreshPage();
            return;
        }

        const iconPaths = [imgPath.item, imgPath.equipIcon, imgPath.weaponIcon];
        const discountOutlineColors = ['#D33827', '#C924D3', '#267600'];
        const discountEntries = this.getDiscountEntries();
        const middleDiscountCount = Math.max(0, discountEntries.length - 2);
        ccTools.destroyAllChild(this.content);
        for (const item of data.items) {
            const { discount } = item;
            const resolved = this.getItemConfig(item.itemId);
            if (!resolved) continue;
            const { tableIndex, config } = resolved;
            const itemNode = instantiate(itemPrefab);
            this.content.addChild(itemNode);
            const buyBtn = itemNode.getChildByName('buyBtn');
            if (buyBtn) {
                const button = buyBtn.getComponent(zoomButton) ?? buyBtn.addComponent(zoomButton);
                this.updateBuyButton(button, item);
                button.onClick = () => this.clickBuy(data, item, button);
            }

            const discountNode = itemNode.getChildByName('discount');
            if (discountNode) {
                discountNode.active = item.buyCount === 0 && discount !== 1;
                if (discountNode.active) {
                    const discountIndex = discountEntries.findIndex(entry => entry[0] === discount);
                    const imageIndex = discountIndex === 0 ? 0
                        : discountIndex > 0 && discountIndex <= Math.ceil(middleDiscountCount / 2) ? 1 : 2;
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

            const noneNode = itemNode.getChildByName('noneNode');
            if (noneNode) noneNode.active = item.buyCount > 0;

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
                nameLab.string = config.name ?? '';
                nameLab.color = new Color(QualityColorArr[config.quality] ?? '#FFFFFF');
            }
            const background = itemNode.getChildByName('bg')?.getComponent(Sprite);
            if (background) {
                ccTools.loadImg(background, imgPath.storeItemBg + config.quality);
            }
            const moneyLayout = itemNode.getChildByName('moneyLayout');
            const priceLab = moneyLayout?.getChildByName('numLab')?.getComponent(Label);
            if (moneyLayout) {
                moneyLayout.active = true;
                const scale = discount !== 1 ? 0.8 : 1;
                moneyLayout.setScale(scale, scale, 1);
            }
            if (priceLab) {
                priceLab.string = ccTools.formatMonetaryNum(config.value ?? 0);
            }
            const moneyLayout2 = itemNode.getChildByName('moneyLayout2');
            if (moneyLayout2) {
                moneyLayout2.active = discount !== 1;
                const discountPriceLab = moneyLayout2.getChildByName('numLab')?.getComponent(Label);
                if (discountPriceLab) {
                    discountPriceLab.string = ccTools.formatMonetaryNum(Math.floor((config.value ?? 0) * discount));
                }
            }
            const currencyType = 'currencyType' in config ? config.currencyType : MonetaryType.silver;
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
        this.displayedData = data;
        this.updateRemainTime();
        this.refreshPage();
    }

    private updateBuyButton(button: zoomButton, item: MarketItemData) {
        button.interactable = item.buyCount === 0;
        const label = button.node.getChildByName('lab')?.getComponent(Label);
        if (label) label.string = item.buyCount === 0 ? '购买' : '已购买';
        const itemNode = button.node.parent;
        const discountNode = itemNode.getChildByName('discount');
        if (discountNode) discountNode.active = item.buyCount === 0 && item.discount !== 1;
        const noneNode = itemNode.getChildByName('noneNode');
        if (noneNode) noneNode.active = item.buyCount > 0;
    }

    private async clickBuy(data: MarketStoreData, item: MarketItemData, button: zoomButton) {
        if (this.purchasing || item.buyCount !== 0
            || data !== ccStorageTools.getData(SaveKey.marketStore) || !data.items.includes(item)) return;
        if (Date.now() >= data.expiresAt) {
            await this.initData().catch(error => console.warn('黑市过期刷新失败', error));
            return;
        }
        const resolved = this.getItemConfig(item.itemId);
        if (!resolved) return;
        const config = resolved.config;
        const price = Math.floor((config.value ?? 0) * item.discount);
        if (!Number.isFinite(price) || price < 0) return;
        const isGold = 'currencyType' in config && config.currencyType === MonetaryType.gold;
        if ((isGold ? pData.gold : pData.money) < price) {
            uiMgr.showTips(isGold ? '金币不足' : '银币不足');
            return;
        }

        this.purchasing = true;
        const rewardData = [[item.itemId, 1]];
        try {
            ccStorageTools.batch(() => {
                if (isGold) {
                    pData.fixGold(-price);
                } else {
                    pData.fixMoney(-price);
                }
                pData.applyRewards(rewardData);
                item.buyCount++;
                ccStorageTools.setData(SaveKey.marketStore, data);
            });
            this.updateBuyButton(button, item);
            await uiMgr.openPage(UIPath.UIReward, { rewardData, rewardsApplied: true });
        } catch (error) {
            console.error('黑市购买或奖励展示失败', error);
        } finally {
            this.purchasing = false;
        }
    }

    private getItemConfig(itemId: number) {
        const configs: (JsonItemData | JsonEquipmentData | JsonWeaponsData)[] = [
            itemConfig.getDataByItemId(itemId),
            equipmentConfig.getDataByItemId(itemId),
            weaponsConfig.getDataByItemId(itemId),
        ];
        const tableIndex = configs.findIndex(config => config !== null);
        return tableIndex < 0 ? null : { tableIndex, config: configs[tableIndex] };
    }

    private getDiscountEntries(): [number, number][] {
        try {
            return JSON.parse(commonConfig.getValue('discountWeight'));
        } catch (error) {
            console.warn('黑市折扣权重配置无效，使用原价', error);
            return [[1, 1]];
        }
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
    private getDiscountIndexes(discountEntries: [number, number][], noLowestDiscountCount: number) {
        const weights = discountEntries.map(entry => entry[1]);
        const discountIndexes: number[] = [];
        if (noLowestDiscountCount >= 2) {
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
